import { randomBytes, randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { decryptElectionSecret } from '@/lib/electionSecurity';
import {
  getNextUnansweredPostIndex,
  isPlatformOwner,
} from '@/lib/elections';
import {
  syncElectionSchedule,
  votingWindowFilter,
} from '@/lib/electionSchedule';
import {
  hashVoterSessionToken,
  voterSessionCookieName,
} from '@/lib/electionVoterSession';

export async function GET(_, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }
    if (!isPlatformOwner(session.user)) {
      return NextResponse.json(
        { success: false, message: 'Only the Platform Owner can inspect ballots.' },
        { status: 403 }
      );
    }
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }
    await connect();
    const election = await Election.findById(id).select('status votingStatus');
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    if (election.status !== 'activated' || election.votingStatus !== 'closed') {
      return NextResponse.json(
        { success: false, message: 'Ballots are hidden until the election is closed.' },
        { status: 423 }
      );
    }
    const ballots = await ElectionVote.find({ electionId: id })
      .select('_id postId candidateId')
      .lean();
    for (let index = ballots.length - 1; index > 0; index -= 1) {
      const swapIndex = randomInt(index + 1);
      [ballots[index], ballots[swapIndex]] = [
        ballots[swapIndex],
        ballots[index],
      ];
    }
    return NextResponse.json({ success: true, ballots });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load ballots' },
      { status: 500 }
    );
  }
}

export async function POST(req, { params }) {
  try {
    const session = await auth();
    if (
      ['branch_admin', 'branch_observer'].includes(
        String(session?.user?.role || '')
      )
    ) {
      return NextResponse.json(
        { success: false, message: 'Branch accounts cannot cast voter ballots.' },
        { status: 403 }
      );
    }
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }
    const body = await req.json();
    const postId = String(body?.postId || '').trim();
    const candidateId = String(body?.candidateId || '').trim();
    const abstain = body?.abstain === true;
    if (
      !mongoose.Types.ObjectId.isValid(postId) ||
      (!abstain && !mongoose.Types.ObjectId.isValid(candidateId))
    ) {
      return NextResponse.json(
        { success: false, message: 'Invalid ballot details.' },
        { status: 400 }
      );
    }

    const token = req.cookies.get(voterSessionCookieName(id))?.value;
    if (!token) {
      return NextResponse.json(
        { success: false, message: 'A valid voter session is required.' },
        { status: 401 }
      );
    }
    const sessionHash = hashVoterSessionToken(token);

    await connect();
    const election = await Election.findById(id).select(
      '+voters.encryptedReceipt +voters.votingSessionHash +voters.votingSessionExpiresAt +voters.votingSessionMethod'
    );
    await syncElectionSchedule(election);
    if (
      !election ||
      election.status !== 'activated' ||
      election.votingStatus !== 'open'
    ) {
      return NextResponse.json(
        { success: false, message: 'This election is not open for voting.' },
        { status: 409 }
      );
    }
    const voter = election.voters.find(
      (item) =>
        item.votingSessionHash === sessionHash &&
        item.votingSessionExpiresAt?.getTime() > Date.now()
    );
    if (!voter) {
      return NextResponse.json(
        { success: false, message: 'Voter session is invalid or expired.' },
        { status: 401 }
      );
    }

    const post = election.posts.id(postId);
    if (!post || (!abstain && !post.candidates.id(candidateId))) {
      return NextResponse.json(
        { success: false, message: 'Choose a candidate for a valid election post.' },
        { status: 400 }
      );
    }
    const postIndex = election.posts.findIndex(
      (item) => String(item._id) === postId
    );
    const nextPostIndex = getNextUnansweredPostIndex(
      election.posts,
      voter.votedPosts,
      voter.abstainedPosts
    );
    if (postIndex !== nextPostIndex) {
      return NextResponse.json(
        {
          success: false,
          message:
            nextPostIndex < 0
              ? 'All posts have already been completed.'
              : 'Vote or skip the current post before continuing.',
        },
        { status: 409 }
      );
    }
    if (!voter.encryptedReceipt) {
      return NextResponse.json(
        { success: false, message: 'Re-enter the ballot to initialize your receipt.' },
        { status: 409 }
      );
    }
    const postMatch = { _id: new mongoose.Types.ObjectId(postId) };
    if (!abstain) {
      postMatch.candidates = {
        $elemMatch: { _id: new mongoose.Types.ObjectId(candidateId) },
      };
    }
    const voterProgressConditions = [
      { votedPosts: { $ne: postId } },
      { abstainedPosts: { $ne: postId } },
      ...election.posts.slice(0, postIndex).map((previousPost) => ({
        $or: [
          { votedPosts: String(previousPost._id) },
          { abstainedPosts: String(previousPost._id) },
        ],
      })),
    ];
    const voterArrayProgressConditions = voterProgressConditions.map(
      (condition) => {
        if (condition.$or) {
          return {
            $or: condition.$or.map((entry) => ({
              ...(entry.votedPosts
                ? { 'voter.votedPosts': entry.votedPosts }
                : {}),
              ...(entry.abstainedPosts
                ? { 'voter.abstainedPosts': entry.abstainedPosts }
                : {}),
            })),
          };
        }
        return Object.fromEntries(
          Object.entries(condition).map(([field, value]) => [
            `voter.${field}`,
            value,
          ])
        );
      }
    );

    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        const updated = await Election.updateOne(
          {
            _id: id,
            status: 'activated',
            votingStatus: 'open',
            ...votingWindowFilter(),
            posts: { $elemMatch: postMatch },
            voters: {
              $elemMatch: {
                membershipId: voter.membershipId,
                votingSessionHash: sessionHash,
                votingSessionExpiresAt: { $gt: new Date() },
                $and: voterProgressConditions,
              },
            },
          },
          {
            $addToSet: {
              [abstain
                ? 'voters.$[voter].abstainedPosts'
                : 'voters.$[voter].votedPosts']: postId,
            },
          },
          {
            arrayFilters: [
              {
                'voter.membershipId': voter.membershipId,
                'voter.votingSessionHash': sessionHash,
                'voter.votingSessionExpiresAt': { $gt: new Date() },
                $and: voterArrayProgressConditions,
              },
            ],
            session: dbSession,
          }
        );
        if (!updated.modifiedCount) {
          const sessionStillValid = await Election.exists({
            _id: id,
            status: 'activated',
            votingStatus: 'open',
            voters: {
              $elemMatch: {
                membershipId: voter.membershipId,
                votingSessionHash: sessionHash,
                votingSessionExpiresAt: { $gt: new Date() },
              },
            },
          });
          if (!sessionStillValid) {
            throw new Error('Voter session is invalid or expired.');
          }
          throw new Error('You have already voted for this post.');
        }
        if (!abstain) {
          await ElectionVote.create(
            [
              {
                _id: new mongoose.Types.ObjectId(
                  randomBytes(12).toString('hex')
                ),
                electionId: election._id,
                postId: new mongoose.Types.ObjectId(postId),
                candidateId: new mongoose.Types.ObjectId(candidateId),
                branch: voter.branch,
              },
            ],
            { session: dbSession }
          );
        }
        await ElectionAuditLog.create(
          [
            {
              electionId: election._id,
              actorRole: 'voter',
              action: 'vote_cast',
              details: 'An anonymous ballot response was recorded.',
              metadata: {
                anonymousReceiptNumber: `AR-${randomBytes(8).toString('hex').toUpperCase()}`,
              },
            },
          ],
          { session: dbSession }
        );
      });
    } finally {
      await dbSession.endSession();
    }

    const updatedElection = await Election.findById(id).select(
      '+voters.votedPosts +voters.abstainedPosts +voters.encryptedReceipt +voters.receiptIssuedAt +voters.votingSessionHash +voters.votingSessionMethod'
    );
    const updatedVoter = updatedElection?.voters.find(
      (item) => item.votingSessionHash === sessionHash
    );
    if (!updatedVoter) {
      return NextResponse.json(
        { success: false, message: 'Voter session is invalid or expired.' },
        { status: 401 }
      );
    }
    const answeredPosts = new Set([
      ...(updatedVoter?.votedPosts || []),
      ...(updatedVoter?.abstainedPosts || []),
    ]);
    const ballotComplete = Boolean(
      updatedElection &&
        updatedElection.posts.every((item) =>
          answeredPosts.has(String(item._id))
        )
    );
    if (ballotComplete && !updatedVoter.receiptIssuedAt) {
      updatedVoter.receiptIssuedAt = new Date();
      await updatedElection.save();
    }

    const response = NextResponse.json({
      success: true,
      message: abstain
        ? 'Your abstention was recorded for this post.'
        : 'Your vote was recorded. Your candidate selection is secret.',
      votedPostIds: updatedVoter?.votedPosts || [],
      abstainedPostIds: updatedVoter?.abstainedPosts || [],
      ...(ballotComplete && updatedVoter.receiptIssuedAt
        ? {
            receiptNumber: decryptElectionSecret(
              updatedVoter.encryptedReceipt
            ),
            receiptIssuedAt: updatedVoter.receiptIssuedAt,
          }
        : {}),
      boothSession: updatedVoter.votingSessionMethod === 'booth',
      sessionEnded:
        ballotComplete && updatedVoter.votingSessionMethod === 'booth',
    });
    response.headers.set('Cache-Control', 'no-store');
    if (ballotComplete && updatedVoter.votingSessionMethod === 'booth') {
      response.cookies.set(voterSessionCookieName(id), '', {
        httpOnly: true,
        sameSite: 'strict',
        secure: process.env.NODE_ENV === 'production',
        path: `/api/elections/${id}`,
        maxAge: 0,
      });
    }
    return response;
  } catch (error) {
    const duplicateVote = error.message === 'You have already voted for this post.';
    const invalidSession = error.message === 'Voter session is invalid or expired.';
    return NextResponse.json(
      {
        success: false,
        message:
          error.message || 'Unable to record your vote. Please try again.',
      },
      { status: invalidSession ? 401 : duplicateVote ? 409 : 500 }
    );
  }
}

import { randomBytes, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { decryptElectionSecret } from '@/lib/electionSecurity';
import {
  isPlatformOwner,
} from '@/lib/elections';

async function recordFailedCodeAttempt(electionId, voter, attemptCount) {
  const locked = attemptCount >= 5;
  await Election.updateOne(
    { _id: electionId, 'voters.membershipId': voter.membershipId },
    {
      $set: {
        'voters.$.failedVotingCodeAttempts': locked ? 0 : attemptCount,
        'voters.$.votingCodeLockedUntil': locked
          ? new Date(Date.now() + 15 * 60 * 1000)
          : null,
      },
    }
  );
  await ElectionAuditLog.create({
    electionId,
    actorRole: 'voter',
    action: 'voter_login_failed',
    details: `Voter code verification failed for branch ${voter.branch}.`,
    metadata: {
      membershipId: voter.membershipId,
      branch: voter.branch,
      reason: 'invalid_voter_code',
    },
  });
}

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
  let voterCode = '';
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
    const membershipId = String(body?.membershipId || '').trim();
    voterCode = String(body?.votingCode || '').trim();
    const postId = String(body?.postId || '').trim();
    const candidateId = String(body?.candidateId || '').trim();
    const abstain = body?.abstain === true;
    if (
      !membershipId ||
      membershipId.length > 100 ||
      !/^\d{8}$/.test(voterCode) ||
      !mongoose.Types.ObjectId.isValid(postId) ||
      (!abstain && !mongoose.Types.ObjectId.isValid(candidateId))
    ) {
      return NextResponse.json(
        { success: false, message: 'Invalid voter or ballot details.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      '+voters.votingCodeHash +voters.encryptedReceipt'
    );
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
        item.membershipId.toLowerCase() === membershipId.toLowerCase()
    );
    if (!voter) {
      await ElectionAuditLog.create({
        electionId: id,
        actorRole: 'voter',
        action: 'voter_login_failed',
        details: 'Voter ballot submission failed for an unrecognized Member No.',
        metadata: {
          membershipId,
          branch: '',
          reason: 'unknown_member_no',
        },
      });
      return NextResponse.json(
        { success: false, message: 'Member No or voter code is invalid.' },
        { status: 401 }
      );
    }
    if (
      voter.votingCodeLockedUntil &&
      voter.votingCodeLockedUntil.getTime() > Date.now()
    ) {
      return NextResponse.json(
        { success: false, message: 'Voter code temporarily locked. Try again later.' },
        { status: 429 }
      );
    }
    if (!(await bcrypt.compare(voterCode, voter.votingCodeHash))) {
      await recordFailedCodeAttempt(
        election._id,
        voter,
        Number(voter.failedVotingCodeAttempts || 0) + 1
      );
      return NextResponse.json(
        { success: false, message: 'Member No or voter code is invalid.' },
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

    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        const updated = await Election.updateOne(
          {
            _id: id,
            status: 'activated',
            votingStatus: 'open',
            posts: { $elemMatch: postMatch },
            voters: {
              $elemMatch: {
                membershipId: voter.membershipId,
                votingCodeHash: voter.votingCodeHash,
                votedPosts: { $ne: postId },
                abstainedPosts: { $ne: postId },
              },
            },
          },
          {
            $addToSet: {
              [abstain
                ? 'voters.$[voter].abstainedPosts'
                : 'voters.$[voter].votedPosts']: postId,
            },
            $set: {
              'voters.$[voter].failedVotingCodeAttempts': 0,
              'voters.$[voter].votingCodeLockedUntil': null,
            },
          },
          {
            arrayFilters: [
              {
                'voter.membershipId': voter.membershipId,
                'voter.votedPosts': { $ne: postId },
                'voter.abstainedPosts': { $ne: postId },
              },
            ],
            session: dbSession,
          }
        );
        if (!updated.modifiedCount) {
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
      '+voters.votedPosts +voters.abstainedPosts +voters.encryptedReceipt +voters.receiptIssuedAt'
    );
    const updatedVoter = updatedElection?.voters.find(
      (item) =>
        item.membershipId.toLowerCase() === membershipId.toLowerCase()
    );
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

    return NextResponse.json({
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
    });
  } catch (error) {
    const duplicateVote = error.message === 'You have already voted for this post.';
    return NextResponse.json(
      {
        success: false,
        message:
          error.message || 'Unable to record your vote. Please try again.',
      },
      { status: duplicateVote ? 409 : 500 }
    );
  }
}

import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  decryptElectionSecret,
  generateVoterReceipt,
} from '@/lib/electionSecurity';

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

export async function POST(req, { params }) {
  try {
    const session = await auth();
    if (
      ['branch_admin', 'branch_observer'].includes(
        String(session?.user?.role || '')
      )
    ) {
      return NextResponse.json(
        { success: false, message: 'Branch accounts cannot use the voter ballot.' },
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
    const votingCode = String(body?.votingCode || '').trim();
    if (!membershipId || membershipId.length > 100 || !/^\d{8}$/.test(votingCode)) {
      return NextResponse.json(
        { success: false, message: 'Enter your Member No and 8-digit voter code.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      '+voters.votingCodeHash +voters.receiptHash +voters.encryptedReceipt'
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
        electionId: election._id,
        actorRole: 'voter',
        action: 'voter_login_failed',
        details: 'Voter ballot access failed for an unrecognized Member No.',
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
    if (!(await bcrypt.compare(votingCode, voter.votingCodeHash))) {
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

    let voterChanged = false;
    if (voter.failedVotingCodeAttempts || voter.votingCodeLockedUntil) {
      voter.failedVotingCodeAttempts = 0;
      voter.votingCodeLockedUntil = null;
      voterChanged = true;
    }
    if (!voter.ballotOpenedAt) {
      voter.ballotOpenedAt = new Date();
      voterChanged = true;
    }
    if (!voter.receiptHash) {
      const reservedReceipts = new Set(
        election.voters.map((entry) => entry.receiptHash).filter(Boolean)
      );
      const receipt = generateVoterReceipt(reservedReceipts);
      voter.receiptHash = receipt.fingerprint;
      voter.encryptedReceipt = receipt.encryptedReceipt;
      voterChanged = true;
    }
    const answeredPosts = new Set([
      ...(voter.votedPosts || []),
      ...(voter.abstainedPosts || []),
    ]);
    const ballotComplete = election.posts.every((post) =>
      answeredPosts.has(String(post._id))
    );
    if (ballotComplete && !voter.receiptIssuedAt) {
      voter.receiptIssuedAt = new Date();
      voterChanged = true;
    }
    if (voterChanged) {
      await election.save();
    }
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: '',
      actorEmail: '',
      actorRole: 'voter',
      action: 'voter_ballot_accessed',
      details: `A voter accessed the ballot for branch ${voter.branch}.`,
      metadata: {
        membershipId: voter.membershipId,
        branch: voter.branch,
      },
    });

    return NextResponse.json({
      success: true,
      voter: { name: voter.name },
      election: {
        name: election.electionName,
        posts: election.posts.map((post) => ({
          id: String(post._id),
          name: post.name,
          candidates: post.candidates.map((candidate) => ({
            id: String(candidate._id),
            name: candidate.name,
          })),
        })),
      },
      votedPostIds: voter.votedPosts || [],
      abstainedPostIds: voter.abstainedPosts || [],
      ...(ballotComplete && voter.receiptIssuedAt
        ? {
            receiptNumber: decryptElectionSecret(voter.encryptedReceipt),
            receiptIssuedAt: voter.receiptIssuedAt,
          }
        : {}),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to verify voter' },
      { status: 500 }
    );
  }
}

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
import { normalizeEmail } from '@/lib/elections';
import { syncElectionSchedule, votingUnavailableMessage } from '@/lib/electionSchedule';
import {
  createVoterSession,
  hashVoterSessionToken,
  isValidVoterPhone,
  voterIdentityMatches,
  voterSessionCookieName,
  VOTER_SESSION_MAX_AGE_SECONDS,
} from '@/lib/electionVoterSession';

const VERIFICATION_ERROR =
  'Verification failed. Please check your details and try again.';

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
      actorName: voter.name,
      membershipId: voter.membershipId,
      branch: voter.branch,
      reason: 'invalid_voter_code',
    },
  });
}

function ballotData(election, voter) {
  const answeredPosts = new Set([
    ...(voter.votedPosts || []),
    ...(voter.abstainedPosts || []),
  ]);
  const ballotComplete = election.posts.every((post) =>
    answeredPosts.has(String(post._id))
  );

  return {
    success: true,
    voter: { name: voter.name, membershipId: voter.membershipId },
    election: {
      name: election.electionName,
      posts: election.posts.map((post) => ({
        id: String(post._id),
        name: post.name,
        candidates: post.candidates.map((candidate) => ({
          id: String(candidate._id),
          name: candidate.name,
          photoUrl: candidate.photoUrl || '',
          logoUrl: candidate.logoUrl || '',
          slogan: candidate.slogan || '',
          branch: candidate.branch || '',
        })),
      })),
    },
    votedPostIds: voter.votedPosts || [],
    abstainedPostIds: voter.abstainedPosts || [],
    skippedPostIds: voter.skippedPosts || [],
    ...(ballotComplete && voter.receiptIssuedAt
      ? {
          receiptNumber: decryptElectionSecret(voter.encryptedReceipt),
          receiptIssuedAt: voter.receiptIssuedAt,
        }
      : {}),
    boothSession: voter.votingSessionMethod === 'booth',
  };
}

async function loadElectionForVoting(id) {
  return Election.findById(id).select(
    '+voters.votingCodeHash +voters.receiptHash +voters.encryptedReceipt +voters.votingSessionHash +voters.votingSessionExpiresAt +voters.votingSessionMethod'
  );
}

function prepareVoterSession(election, voter) {
  if (!voter.ballotOpenedAt) {
    voter.ballotOpenedAt = new Date();
  }
  if (!voter.receiptHash) {
    const reservedReceipts = new Set(
      election.voters.map((entry) => entry.receiptHash).filter(Boolean)
    );
    const receipt = generateVoterReceipt(reservedReceipts);
    voter.receiptHash = receipt.fingerprint;
    voter.encryptedReceipt = receipt.encryptedReceipt;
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
  }
}

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id.' },
        { status: 400 }
      );
    }
    const cookieName = voterSessionCookieName(id);
    const token = req.cookies.get(cookieName)?.value;
    if (!token) {
      return NextResponse.json(
        { success: false, message: 'Voter session required.' },
        { status: 401 }
      );
    }

    await connect();
    const election = await loadElectionForVoting(id);
    await syncElectionSchedule(election);
    if (
      !election ||
      election.status !== 'activated' ||
      election.votingStatus !== 'open'
    ) {
      return NextResponse.json(
        { success: false, message: votingUnavailableMessage(election) },
        { status: 409 }
      );
    }
    const sessionHash = hashVoterSessionToken(token);
    const voter = election.voters.find(
      (item) =>
        item.votingSessionHash === sessionHash &&
        item.votingSessionExpiresAt?.getTime() > Date.now()
    );
    if (!voter) {
      const response = NextResponse.json(
        { success: false, message: 'Voter session is invalid or expired.' },
        { status: 401 }
      );
      response.cookies.set(cookieName, '', {
        httpOnly: true,
        sameSite: 'strict',
        secure: process.env.NODE_ENV === 'production',
        path: `/api/elections/${id}`,
        maxAge: 0,
      });
      return response;
    }

    const response = NextResponse.json(ballotData(election, voter));
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to restore voter session.' },
      { status: 500 }
    );
  }
}

export async function POST(req, { params }) {
  try {
    const accountSession = await auth();
    if (
      ['branch_admin', 'branch_observer'].includes(
        String(accountSession?.user?.role || '')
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
        { success: false, message: 'Invalid election id.' },
        { status: 400 }
      );
    }

    const body = await req.json();
    const membershipId = String(body?.membershipId || '').trim();
    const fullName = String(body?.fullName || '').trim();
    const email = normalizeEmail(body?.email);
    const phone = String(body?.phone || '').trim();
    const votingCode = String(body?.votingCode || '').trim();
    if (
      !membershipId ||
      membershipId.length > 100 ||
      !fullName ||
      fullName.length > 120 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !isValidVoterPhone(phone) ||
      !/^\d{8}$/.test(votingCode)
    ) {
      return NextResponse.json(
        { success: false, message: VERIFICATION_ERROR },
        { status: 401 }
      );
    }

    await connect();
    const election = await loadElectionForVoting(id);
    await syncElectionSchedule(election);
    if (
      !election ||
      election.status !== 'activated' ||
      election.votingStatus !== 'open'
    ) {
      return NextResponse.json(
        { success: false, message: votingUnavailableMessage(election) },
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
        { success: false, message: VERIFICATION_ERROR },
        { status: 401 }
      );
    }
    if (
      voter.votingCodeLockedUntil &&
      voter.votingCodeLockedUntil.getTime() > Date.now()
    ) {
      return NextResponse.json(
        { success: false, message: 'Voter verification is temporarily locked. Try again later.' },
        { status: 429 }
      );
    }

    const codeValid = voter.votingCodeHash
      ? await bcrypt.compare(votingCode, voter.votingCodeHash)
      : false;
    const identityMatches = voterIdentityMatches(voter, {
      email,
      fullName,
      phone,
    });
    if (!codeValid || !identityMatches) {
      if (!codeValid) {
        await recordFailedCodeAttempt(
          election._id,
          voter,
          Number(voter.failedVotingCodeAttempts || 0) + 1
        );
      } else {
        await ElectionAuditLog.create({
          electionId: election._id,
          actorRole: 'voter',
          action: 'voter_login_failed',
          details: `Voter identity verification failed for branch ${voter.branch}.`,
          metadata: {
            actorName: voter.name,
            membershipId: voter.membershipId,
            branch: voter.branch,
            reason: 'identity_mismatch',
          },
        });
      }
      return NextResponse.json(
        { success: false, message: VERIFICATION_ERROR },
        { status: 401 }
      );
    }

    voter.failedVotingCodeAttempts = 0;
    voter.votingCodeLockedUntil = null;
    const voterSession = createVoterSession();
    voter.votingSessionHash = voterSession.hash;
    voter.votingSessionExpiresAt = voterSession.expiresAt;
    voter.votingSessionMethod = 'online';
    prepareVoterSession(election, voter);
    await election.save();

    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: '',
      actorEmail: '',
      actorRole: 'voter',
      action: 'voter_ballot_accessed',
      details: `A voter accessed the ballot for branch ${voter.branch}.`,
      metadata: {
        actorName: voter.name,
        membershipId: voter.membershipId,
        branch: voter.branch,
      },
    });

    const response = NextResponse.json(ballotData(election, voter));
    response.headers.set('Cache-Control', 'no-store');
    response.cookies.set(voterSessionCookieName(id), voterSession.token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      path: `/api/elections/${id}`,
      maxAge: VOTER_SESSION_MAX_AGE_SECONDS,
    });
    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to verify voter.' },
      { status: 500 }
    );
  }
}

import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  boothClientFingerprint,
  isBoothClientLocked,
  recordFailedBoothAttempt,
} from '@/lib/electionBoothRateLimit';
import {
  BOOTH_ACCESS_CODE_MAX_AGE_MS,
  BOOTH_SESSION_MAX_AGE_SECONDS,
  boothIdentityMatches,
  createVoterSession,
  normalizeVoterName,
} from '@/lib/electionVoterSession';
import {
  decryptElectionSecret,
  fingerprintElectionSecret,
  generateNumericCode,
  generateVoterReceipt,
} from '@/lib/electionSecurity';
import { normalizeEmail } from '@/lib/elections';
import { syncElectionSchedule, votingUnavailableMessage, votingWindowFilter } from '@/lib/electionSchedule';

const ACCESS_CODE_ERROR =
  'This booth code is invalid, expired, or has already been used.';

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
    boothSession: true,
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
  };
}

export async function GET(_, { params }) {
  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election ID.' },
        { status: 400 }
      );
    }
    await connect();
    const election = await Election.findById(id).select(
      'physicalVotingEnabled status votingStatus electionStartAt electionEndAt electionDate lifecycleStatus openedAt closedAt'
    );
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    await syncElectionSchedule(election);
    const available =
      election.physicalVotingEnabled &&
      election.status === 'activated' &&
      election.votingStatus === 'open';
    const response = NextResponse.json({
      success: true,
      enabled: Boolean(election.physicalVotingEnabled),
      available,
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to check booth availability.' },
      { status: 500 }
    );
  }
}

export async function POST(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }
    if (session.user.role !== 'branch_admin') {
      return NextResponse.json(
        { success: false, message: 'Only the assigned Branch Admin can authorize booth access.' },
        { status: 403 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election ID.' },
        { status: 400 }
      );
    }
    const body = await req.json();
    const membershipId = String(body?.membershipId || '').trim();
    const fullName = String(body?.fullName || '').trim();
    const className = String(body?.className || '').trim();
    if (
      !membershipId ||
      membershipId.length > 100 ||
      !fullName ||
      fullName.length > 120 ||
      !className ||
      className.length > 100
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Enter the voter's admission number, full name, and class.",
        },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      '+voters.boothAccessCodeFingerprint'
    );
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    if (
      !election.physicalVotingEnabled ||
      String(session.user.electionId || '') !== String(election._id)
    ) {
      return NextResponse.json(
        { success: false, message: 'You cannot authorize booth access for this election.' },
        { status: 403 }
      );
    }
    await syncElectionSchedule(election);
    if (election.status !== 'activated' || election.votingStatus !== 'open') {
      return NextResponse.json(
        { success: false, message: 'Booth authorization is only available while voting is open.' },
        { status: 409 }
      );
    }

    const branchName = String(session.user.branchName || '').trim().toLowerCase();
    const voter = election.voters.find(
      (item) =>
        String(item.membershipId || '').toLowerCase() === membershipId.toLowerCase() &&
        normalizeVoterName(item.name) === normalizeVoterName(fullName) &&
        String(item.className || '').trim().toLowerCase() ===
          className.toLowerCase() &&
        branchName &&
        [item.branch, item.className].some(
          (value) => String(value || '').trim().toLowerCase() === branchName
        )
    );
    if (!voter) {
      return NextResponse.json(
        { success: false, message: 'Voter not found in your assigned branch or class.' },
        { status: 404 }
      );
    }
    const answeredPosts = new Set([
      ...(voter.votedPosts || []),
      ...(voter.abstainedPosts || []),
    ]);
    if (election.posts.every((post) => answeredPosts.has(String(post._id)))) {
      return NextResponse.json(
        { success: false, message: 'This voter has already completed the ballot.' },
        { status: 409 }
      );
    }

    let accessCode = '';
    let accessCodeFingerprint = '';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      accessCode = generateNumericCode(10);
      accessCodeFingerprint = fingerprintElectionSecret(accessCode);
      if (
        !election.voters.some(
          (item) => item.boothAccessCodeFingerprint === accessCodeFingerprint
        )
      ) {
        break;
      }
      accessCode = '';
    }
    if (!accessCode) {
      throw new Error('Unable to create a unique booth access code.');
    }

    const expiresAt = new Date(Date.now() + BOOTH_ACCESS_CODE_MAX_AGE_MS);
    const updated = await Election.updateOne(
      {
        _id: election._id,
        status: 'activated',
        votingStatus: 'open',
        physicalVotingEnabled: true,
        voters: { $elemMatch: { membershipId: voter.membershipId } },
      },
      {
        $set: {
          'voters.$.boothAccessCodeHash': await bcrypt.hash(accessCode, 10),
          'voters.$.boothAccessCodeFingerprint': accessCodeFingerprint,
          'voters.$.boothAccessCodeExpiresAt': expiresAt,
        },
      }
    );
    if (!updated.modifiedCount) {
      return NextResponse.json(
        { success: false, message: 'Voter or election status changed; refresh and try again.' },
        { status: 409 }
      );
    }

    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: 'branch_admin',
      action: 'booth_voter_authorized',
      details: `A voter was authorized for a physical booth in branch ${voter.branch}.`,
      metadata: { membershipId: voter.membershipId, branch: voter.branch },
    });

    const response = NextResponse.json({
      success: true,
      voterName: voter.name,
      membershipId: voter.membershipId,
      className: voter.className || '',
      accessCode,
      expiresAt,
      message: 'Give this one-time code to the voter for entry at the private booth.',
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to authorize booth access.' },
      { status: 500 }
    );
  }
}

export async function PUT(req, { params }) {
  try {
    const accountSession = await auth();
    if (
      [
        'admin',
        'superadmin',
        'election_superadmin',
        'organizer',
        'branch_admin',
        'branch_observer',
      ].includes(
        String(accountSession?.user?.role || '')
      )
    ) {
      return NextResponse.json(
        { success: false, message: 'Officials must not use a physical booth session.' },
        { status: 403 }
      );
    }
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: ACCESS_CODE_ERROR },
        { status: 401 }
      );
    }
    const body = await req.json();
    const accessCode = String(body?.accessCode || '').trim();
    const membershipId = String(body?.membershipId || '').trim();
    const fullName = String(body?.fullName || '').trim();
    const className = String(body?.className || '').trim();
    if (!/^\d{10}$/.test(accessCode) || !membershipId || membershipId.length > 100 ||
        !fullName || fullName.length > 120 || !className || className.length > 100) {
      return NextResponse.json(
        { success: false, message: ACCESS_CODE_ERROR },
        { status: 401 }
      );
    }

    await connect();
    const clientFingerprint = boothClientFingerprint(req, id);
    if (await isBoothClientLocked(id, clientFingerprint)) {
      return NextResponse.json(
        { success: false, message: 'Too many invalid booth codes. Try again later.' },
        { status: 429 }
      );
    }
    const election = await Election.findById(id).select(
      '+voters.boothAccessCodeHash +voters.boothAccessCodeFingerprint +voters.boothAccessCodeExpiresAt +voters.receiptHash +voters.encryptedReceipt'
    );
    if (!election) {
      return NextResponse.json(
        { success: false, message: ACCESS_CODE_ERROR },
        { status: 401 }
      );
    }
    await syncElectionSchedule(election);
    if (
      !election.physicalVotingEnabled ||
      election.status !== 'activated' ||
      election.votingStatus !== 'open'
    ) {
      return NextResponse.json(
        { success: false, message: votingUnavailableMessage(election) },
        { status: 409 }
      );
    }

    const fingerprint = fingerprintElectionSecret(accessCode);
    const voter = election.voters.find(
      (item) => item.boothAccessCodeFingerprint === fingerprint &&
        boothIdentityMatches(item, { membershipId, fullName, className })
    );
    if (!voter) {
      const locked = await recordFailedBoothAttempt(id, clientFingerprint);
      return NextResponse.json(
        {
          success: false,
          message: locked
            ? 'Too many invalid booth codes. Try again later.'
            : ACCESS_CODE_ERROR,
        },
        { status: locked ? 429 : 401 }
      );
    }
    const now = new Date();
    const codeValid =
      voter.boothAccessCodeExpiresAt?.getTime() > now.getTime() &&
      voter.boothAccessCodeHash &&
      (await bcrypt.compare(accessCode, voter.boothAccessCodeHash));
    if (!codeValid) {
      const locked = await recordFailedBoothAttempt(
        id,
        clientFingerprint,
        now
      );
      return NextResponse.json(
        {
          success: false,
          message: locked
            ? 'Too many invalid booth codes. Try again later.'
            : ACCESS_CODE_ERROR,
        },
        { status: locked ? 429 : 401 }
      );
    }

    const sessionToken = createVoterSession(BOOTH_SESSION_MAX_AGE_SECONDS);
    const reservedReceipts = new Set(
      election.voters.map((item) => item.receiptHash).filter(Boolean)
    );
    const receipt = voter.receiptHash
      ? null
      : generateVoterReceipt(reservedReceipts);
    const sessionFilter = {
      _id: election._id,
      status: 'activated',
      votingStatus: 'open',
      physicalVotingEnabled: true,
      ...votingWindowFilter(),
      voters: {
        $elemMatch: {
          membershipId: voter.membershipId,
          boothAccessCodeFingerprint: fingerprint,
          boothAccessCodeExpiresAt: { $gt: now },
        },
      },
    };
    const setFields = {
      'voters.$[voter].votingSessionHash': sessionToken.hash,
      'voters.$[voter].votingSessionExpiresAt': sessionToken.expiresAt,
      'voters.$[voter].votingSessionMethod': 'booth',
      'voters.$[voter].ballotOpenedAt': voter.ballotOpenedAt || now,
    };
    if (receipt) {
      setFields['voters.$[voter].receiptHash'] = receipt.fingerprint;
      setFields['voters.$[voter].encryptedReceipt'] = receipt.encryptedReceipt;
    }
    const consumed = await Election.updateOne(
      sessionFilter,
      {
        $set: setFields,
        $unset: {
          'voters.$[voter].boothAccessCodeHash': '',
          'voters.$[voter].boothAccessCodeFingerprint': '',
          'voters.$[voter].boothAccessCodeExpiresAt': '',
        },
      },
      {
        arrayFilters: [
          {
            'voter.membershipId': voter.membershipId,
            'voter.boothAccessCodeFingerprint': fingerprint,
            'voter.boothAccessCodeExpiresAt': { $gt: now },
          },
        ],
      }
    );
    if (!consumed.modifiedCount) {
      return NextResponse.json(
        { success: false, message: ACCESS_CODE_ERROR },
        { status: 401 }
      );
    }

    const updatedElection = await Election.findById(id).select(
      '+voters.votedPosts +voters.abstainedPosts +voters.encryptedReceipt +voters.receiptIssuedAt +voters.votingSessionHash +voters.votingSessionExpiresAt +voters.votingSessionMethod'
    );
    const updatedVoter = updatedElection?.voters.find(
      (item) => item.votingSessionHash === sessionToken.hash
    );
    if (!updatedElection || !updatedVoter) {
      throw new Error('Unable to load the authorized booth session.');
    }
    await ElectionAuditLog.create({
      electionId: updatedElection._id,
      actorRole: 'voter',
      action: 'voter_booth_session_started',
      details: `A voter entered a physical booth for branch ${updatedVoter.branch}.`,
      metadata: {
        actorName: updatedVoter.name,
        membershipId: updatedVoter.membershipId,
        branch: updatedVoter.branch,
      },
    });

    const response = NextResponse.json(ballotData(updatedElection, updatedVoter));
    response.headers.set('Cache-Control', 'no-store');
    response.cookies.set(`election-voter-${id}`, sessionToken.token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      path: `/api/elections/${id}`,
      maxAge: BOOTH_SESSION_MAX_AGE_SECONDS,
    });
    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to start the booth session.' },
      { status: 500 }
    );
  }
}

import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  canManageElection,
  isBranchUser,
  isPlatformOwner,
  normalizeEmail,
} from '@/lib/elections';
import { decryptElectionSecret } from '@/lib/electionSecurity';
import { provisionVoterCode } from '@/lib/electionAccounts';
import { isValidVoterPhone } from '@/lib/electionVoterSession';
import { markVoterRegisterPendingReview, saveVoterRegisterBeforeStart } from '@/lib/electionVoterRegister';
import { electionRegistrationClosedMessage, isCandidateRegistrationClosed } from '@/lib/electionSchedule';

function safeVoter(
  voter,
  { includeEmail = true, includePhone = true, includeFullCode = false } = {}
) {
  return {
    name: voter.name,
    membershipId: voter.membershipId,
    className: voter.className || '',
    ...(includeEmail ? { email: voter.email } : {}),
    ...(includePhone ? { phone: voter.phone || '' } : {}),
    branch: voter.branch,
    ...(includeFullCode
      ? {
          votingCode: voter.encryptedVotingCode
            ? decryptElectionSecret(voter.encryptedVotingCode)
            : '(###)',
        }
      : {}),
  };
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
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }

    await connect();
    const electionQuery = Election.findById(id);
    if (isPlatformOwner(session.user)) {
      electionQuery.select('+voters.encryptedVotingCode');
    }
    const election = await electionQuery.lean();
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    const branchScopedAccess = Boolean(
      isBranchUser(session.user) &&
      String(session.user.electionId || '') === String(election._id) &&
      String(session.user.branchName || '').trim()
    );
    if (!canManageElection(session.user, election) && !branchScopedAccess) {
      return NextResponse.json(
        { success: false, message: 'You cannot manage voter records.' },
        { status: 403 }
      );
    }

    const voters = branchScopedAccess
      ? election.voters.filter(
          (voter) =>
            String(voter.branch || '').trim() ===
            String(session.user.branchName || '').trim()
        )
      : election.voters;

    return NextResponse.json({
      success: true,
      voters: voters.map((voter) =>
        safeVoter(
          voter,
          {
            includeEmail: !branchScopedAccess,
            includePhone:
              !branchScopedAccess || session.user.role === 'branch_admin',
            includeFullCode: isPlatformOwner(session.user),
          }
        )
      ),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load voters' },
      { status: 500 }
    );
  }
}

export async function POST(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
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
    const action = String(body?.action || '');
    if (!['add', 'edit', 'delete'].includes(action)) {
      return NextResponse.json(
        { success: false, message: 'Choose add, edit, or delete.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      '+voters.votingCodeHash +voters.votingCodeFingerprint +voters.encryptedVotingCode'
    );
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot manage voter records.' },
        { status: 403 }
      );
    }
    if (action === 'add' && isCandidateRegistrationClosed(election)) {
      return NextResponse.json(
        { success: false, message: electionRegistrationClosedMessage(election) },
        { status: 409 }
      );
    }
    if (
      !['draft', 'rejected', 'approved'].includes(election.status) ||
      election.votingStatus !== 'closed' ||
      election.openedAt ||
      (await ElectionVote.exists({ electionId: election._id }))
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Voter records are locked after the setup is submitted for approval.',
        },
        { status: 409 }
      );
    }

    const membershipId = String(
      action === 'add' ? body?.membershipId : body?.targetMembershipId
    ).trim();
    if (!membershipId) {
      return NextResponse.json(
        { success: false, message: 'Member No is required.' },
        { status: 400 }
      );
    }
    const voterIndex = election.voters.findIndex(
      (voter) =>
        voter.membershipId.toLowerCase() === membershipId.toLowerCase()
    );

    if (action === 'add') {
      const name = String(body?.name || '').trim();
      const branch = String(body?.branch || '').trim();
      const className = String(body?.className || '').trim();
      const email = normalizeEmail(body?.email);
      const phone = String(body?.phone || '').trim();
      const hasBothContactMethods = Boolean(email && phone);
      if (
        !name ||
        !branch ||
        (election.physicalVotingEnabled && !className) ||
        (!hasBothContactMethods && !election.physicalVotingEnabled) ||
        (election.physicalVotingEnabled && Boolean(email) !== Boolean(phone))
      ) {
        return NextResponse.json(
          {
            success: false,
            message:
              'Name and branch are required. Physical booth elections also require a class; provide both email and phone, or enable physical booths for voters without contact details.',
          },
          { status: 400 }
        );
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json(
          { success: false, message: 'Enter a valid voter email address.' },
          { status: 400 }
        );
      }
      if (phone && !isValidVoterPhone(phone)) {
        return NextResponse.json(
          { success: false, message: 'Enter a valid voter phone number.' },
          { status: 400 }
        );
      }
      if (!election.branches.includes(branch)) {
        return NextResponse.json(
          { success: false, message: 'Choose a configured election branch.' },
          { status: 400 }
        );
      }
      if (voterIndex >= 0) {
        return NextResponse.json(
          { success: false, message: 'A voter already exists with this Member No.' },
          { status: 409 }
        );
      }
      if (
        election.packageSnapshot?.voterLimit > 0 &&
        election.voters.length >= election.packageSnapshot.voterLimit
      ) {
        return NextResponse.json(
          {
            success: false,
            message: `This package allows at most ${election.packageSnapshot.voterLimit} voters.`,
          },
          { status: 409 }
        );
      }

      const reservedCodes = new Set(
        election.voters
          .map((voter) => voter.votingCodeFingerprint)
          .filter(Boolean)
      );
      const code = await provisionVoterCode(reservedCodes);
      election.voters.push({
        name,
        membershipId,
        branch,
        className,
        email,
        phone,
        votingCodeHash: code.hash,
        votingCodeFingerprint: code.fingerprint,
        encryptedVotingCode: code.encryptedCode,
      });
      markVoterRegisterPendingReview(election);
      await saveVoterRegisterBeforeStart(election);
      await ElectionAuditLog.create({
        electionId: election._id,
        actorId: String(session.user.id || ''),
        actorEmail: normalizeEmail(session.user.email),
        actorRole: String(session.user.role || ''),
        action: 'voter_added',
        details: `A voter record was added for branch ${branch}.`,
        metadata: { branch },
      });
      return NextResponse.json({
        success: true,
        message: isPlatformOwner(session.user)
          ? 'Voter added. Deliver this separate voting code securely; it is shown only once.'
          : 'Voter added. The voting code is hidden from this account.',
        voter: safeVoter(election.voters[election.voters.length - 1]),
        votingCode: isPlatformOwner(session.user) ? code.code : '(###)',
      });
    }

    if (voterIndex < 0) {
      return NextResponse.json(
        { success: false, message: 'Voter not found.' },
        { status: 404 }
      );
    }
    const voter = election.voters[voterIndex];
    if ((voter.votedPosts || []).length) {
      return NextResponse.json(
        { success: false, message: 'A voter record cannot be changed after voting.' },
        { status: 409 }
      );
    }

    if (action === 'delete') {
      election.voters.splice(voterIndex, 1);
    } else {
      if (body?.name !== undefined) {
        voter.name = String(body.name).trim();
      }
      if (body?.email !== undefined) {
        const email = normalizeEmail(body.email);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return NextResponse.json(
            { success: false, message: 'Enter a valid voter email address.' },
            { status: 400 }
          );
        }
        voter.email = email;
      }
      if (body?.phone !== undefined) {
        const phone = String(body.phone || '').trim();
        if (phone && !isValidVoterPhone(phone)) {
          return NextResponse.json(
            { success: false, message: 'Enter a valid voter phone number.' },
            { status: 400 }
          );
        }
        voter.phone = phone;
      }
      if (body?.branch !== undefined) {
        const branch = String(body.branch).trim();
        if (!election.branches.includes(branch)) {
          return NextResponse.json(
            { success: false, message: 'Choose a configured election branch.' },
            { status: 400 }
          );
        }
        voter.branch = branch;
      }
      if (body?.className !== undefined) {
        voter.className = String(body.className || '').trim();
      }
      if (!voter.name) {
        return NextResponse.json(
          { success: false, message: 'Voter name cannot be empty.' },
          { status: 400 }
        );
      }
    }

    markVoterRegisterPendingReview(election);
    await election.save();
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: action === 'delete' ? 'voter_deleted' : 'voter_updated',
      details: `A voter record was ${action === 'delete' ? 'deleted' : 'updated'}.`,
      metadata: { branch: voter.branch },
    });

    return NextResponse.json({
      success: true,
      message: `Voter ${action === 'delete' ? 'deleted' : 'updated'}.`,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to update voter records' },
      { status: error.code === 'ELECTION_REGISTRATION_CLOSED' ? 409 : 500 }
    );
  }
}

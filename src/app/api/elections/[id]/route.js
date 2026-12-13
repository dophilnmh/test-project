import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionDeleteOtp from '@/app/models/ElectionDeleteOtp';
import Organizer from '@/app/models/Organizer';
import User from '@/app/models/User';
import {
  candidateApplicationsForBranch,
  canManageElection,
  canViewElection,
  isBranchUser,
  isPlatformOwner,
  normalizeEmail,
  normalizeElectionPayload,
} from '@/lib/elections';
import { syncElectionSchedule } from '@/lib/electionSchedule';

function hashCode(code) {
  return createHash('sha256').update(String(code)).digest('hex');
}

function branchElectionSummary(election, user) {
  if (!isBranchUser(user)) return election;
  return {
    _id: election._id,
    electionName: election.electionName,
    cooperativeName: election.cooperativeName,
    electionDate: election.electionDate,
    status: election.status,
    votingStatus: election.votingStatus,
    physicalVotingEnabled: election.physicalVotingEnabled,
    branches: [user.branchName],
    candidateApplications: candidateApplicationsForBranch(
      election.candidateApplications,
      user.branchName
    ),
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
    const election = await Election.findById(id);
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    if (!canViewElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot access this election' },
        { status: 403 }
      );
    }

    await syncElectionSchedule(election);
    return NextResponse.json({
      success: true,
      election: branchElectionSummary(election.toObject(), session.user),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load election' },
      { status: 500 }
    );
  }
}

export async function PATCH(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user?.email || !isPlatformOwner(session.user)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Only the Platform Owner can edit election setup.',
        },
        { status: session?.user ? 403 : 401 }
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
    const normalized = normalizeElectionPayload(body);
    if (normalized.error) {
      return NextResponse.json(
        { success: false, message: normalized.error },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findOne({
      _id: id,
      createdByEmail: normalizeEmail(session.user.email),
      status: { $in: ['draft', 'rejected'] },
    });
    if (!election) {
      return NextResponse.json(
        {
          success: false,
          message: 'Only the creator can edit a draft or rejected election.',
        },
        { status: 403 }
      );
    }
    if (
      normalizeEmail(election.electionSuperAdminEmail) !==
      normalized.data.electionSuperAdminEmail
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'The assigned Election Super Admin cannot be changed after election creation.',
        },
        { status: 409 }
      );
    }
    const updatedBranches = new Set(
      normalized.data.branches.map((branch) => branch.toLowerCase())
    );
    if (
      election.voters.some(
        (voter) => !updatedBranches.has(voter.branch.toLowerCase())
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Keep every branch with registered voters when editing the election setup.',
        },
        { status: 409 }
      );
    }

    const configuration = { ...normalized.data };
    delete configuration.voters;
    Object.assign(election, configuration);
    election.status = 'draft';
    election.rejectionReason = '';
    await election.save();
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'election_setup_updated',
      details: 'Platform Owner updated election setup.',
    });

    return NextResponse.json({ success: true, election });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to update election' },
      { status: 500 }
    );
  }
}

export async function DELETE(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json(
        {
          success: false,
          message: 'Sign in with an election manager account to delete election setup.',
        },
        { status: session?.user ? 403 : 401 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const otp = String(body?.otp || '').trim();
    if (!/^\d{6}$/.test(otp)) {
      return NextResponse.json(
        { success: false, message: 'Enter the six-digit OTP sent to your email.' },
        { status: 400 }
      );
    }

    await connect();
    const email = normalizeEmail(session.user.email);
    const election = await Election.findById(id);
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot delete this election.' },
        { status: 403 }
      );
    }
    const deletableStatuses = [
      'draft',
      'pending_approval',
      'approved',
      'rejected',
    ];
    if (!deletableStatuses.includes(election.status)) {
      return NextResponse.json(
        { success: false, message: 'Only elections awaiting activation can be deleted.' },
        { status: 409 }
      );
    }
    if (
      election.votingStatus !== 'closed' ||
      election.openedAt ||
      (await ElectionVote.exists({ electionId: election._id }))
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'An election with voting activity cannot be deleted.',
        },
        { status: 409 }
      );
    }

    const otpRecord = await ElectionDeleteOtp.findOne({
      electionId: id,
      email,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    });
    if (!otpRecord || otpRecord.attempts >= 5) {
      return NextResponse.json(
        { success: false, message: 'Invalid, expired, or locked OTP. Request a new code.' },
        { status: 400 }
      );
    }
    if (otpRecord.codeHash !== hashCode(otp)) {
      const attemptedOtp = await ElectionDeleteOtp.findOneAndUpdate(
        { _id: otpRecord._id, usedAt: null, attempts: { $lt: 5 } },
        { $inc: { attempts: 1 } },
        { new: true }
      );
      const attempts = attemptedOtp?.attempts ?? 5;
      if (attemptedOtp && attempts >= 5) {
        await ElectionDeleteOtp.updateOne(
          { _id: attemptedOtp._id, usedAt: null },
          { $set: { usedAt: new Date() } }
        );
      }
      return NextResponse.json(
        {
          success: false,
          message:
            attempts >= 5
              ? 'Too many incorrect OTP attempts. Request a new code.'
              : 'Invalid or expired OTP.',
        },
        { status: 400 }
      );
    }

    const claimedOtp = await ElectionDeleteOtp.findOneAndUpdate(
      {
        _id: otpRecord._id,
        usedAt: null,
        expiresAt: { $gt: new Date() },
        attempts: { $lt: 5 },
      },
      { $set: { usedAt: new Date() } },
      { new: true }
    );
    if (!claimedOtp) {
      return NextResponse.json(
        { success: false, message: 'This OTP has expired or has already been used.' },
        { status: 400 }
      );
    }

    const deletedElection = await Election.findOneAndDelete({
      _id: election._id,
      status: { $in: deletableStatuses },
      votingStatus: 'closed',
      openedAt: null,
    });
    if (!deletedElection) {
      return NextResponse.json(
        { success: false, message: 'Election setup changed; refresh and try again.' },
        { status: 409 }
      );
    }

    await Promise.all([
      User.updateOne(
        { _id: election.electionSuperAdminId },
        { $pull: { electionSuperAdminFor: election._id } }
      ),
      Organizer.updateOne(
        { _id: election.electionSuperAdminId },
        { $pull: { electionSuperAdminFor: election._id } }
      ),
    ]);

    return NextResponse.json({
      success: true,
      message: 'Election setup deleted after OTP verification.',
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to delete election setup' },
      { status: 500 }
    );
  }
}

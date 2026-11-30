import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import ElectionVote from '@/app/models/ElectionVote';
import Organizer from '@/app/models/Organizer';
import User from '@/app/models/User';
import {
  canViewElection,
  isBranchUser,
  isPlatformOwner,
  normalizeEmail,
  normalizeElectionPayload,
} from '@/lib/elections';

function branchElectionSummary(election, user) {
  if (!isBranchUser(user)) return election;
  return {
    _id: election._id,
    electionName: election.electionName,
    cooperativeName: election.cooperativeName,
    electionDate: election.electionDate,
    status: election.status,
    votingStatus: election.votingStatus,
    branches: [user.branchName],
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
    const election = await Election.findById(id).lean();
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

    return NextResponse.json({
      success: true,
      election: branchElectionSummary(election, session.user),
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

export async function DELETE(_, { params }) {
  try {
    const session = await auth();
    if (!session?.user?.email || !isPlatformOwner(session.user)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Only the Platform Owner can delete election setup.',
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
          message: 'Only the creator can delete a draft or rejected election.',
        },
        { status: 403 }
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

    const deletedElection = await Election.findOneAndDelete({
      _id: election._id,
      createdByEmail: normalizeEmail(session.user.email),
      status: { $in: ['draft', 'rejected'] },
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
      message: 'Election setup deleted.',
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to delete election setup' },
      { status: 500 }
    );
  }
}

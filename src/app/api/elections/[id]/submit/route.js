import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  isPlatformOwner,
  normalizeEmail,
  normalizeElectionPayload,
} from '@/lib/elections';

export async function POST(_, { params }) {
  try {
    const session = await auth();
    if (!session?.user?.email || !isPlatformOwner(session.user)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Only the Platform Owner can submit an election for review.',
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
    }).select('+voters.votingCodeHash');
    if (!election) {
      return NextResponse.json(
        {
          success: false,
          message: 'Only the creator can submit a draft or rejected election.',
        },
        { status: 403 }
      );
    }

    const normalized = normalizeElectionPayload(election.toObject(), true);
    if (normalized.error) {
      return NextResponse.json(
        { success: false, message: normalized.error },
        { status: 400 }
      );
    }
    if (
      !election.voters.length ||
      election.voters.some((voter) => !voter.votingCodeHash)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Upload a valid voter workbook before submitting this election.',
        },
        { status: 400 }
      );
    }

    election.status = 'pending_approval';
    election.rejectionReason = '';
    await election.save();
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'election_submitted',
      details: 'Election was submitted for Platform Owner approval.',
    });

    return NextResponse.json({
      success: true,
      message: 'Election submitted for approval.',
      election: {
        _id: election._id,
        electionName: election.electionName,
        status: election.status,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to submit election' },
      { status: 500 }
    );
  }
}

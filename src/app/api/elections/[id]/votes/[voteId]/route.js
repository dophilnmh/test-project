import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { isPlatformOwner, normalizeEmail } from '@/lib/elections';

async function authorizeOwner(session, electionId) {
  if (!session?.user) return { error: 'Authentication required', status: 401 };
  if (!isPlatformOwner(session.user)) {
    return { error: 'Only the Platform Owner can edit or delete ballots.', status: 403 };
  }
  if (!mongoose.Types.ObjectId.isValid(electionId)) {
    return { error: 'Invalid election id', status: 400 };
  }

  const election = await Election.findById(electionId);
  if (!election) return { error: 'Election not found', status: 404 };
  if (election.status !== 'activated' || election.votingStatus !== 'closed') {
    return {
      error: 'Ballots can only be managed after the election is closed.',
      status: 423,
    };
  }
  return { election };
}

export async function PATCH(req, { params }) {
  try {
    const session = await auth();
    const { id, voteId } = await params;
    await connect();
    const access = await authorizeOwner(session, id);
    if (access.error) {
      return NextResponse.json(
        { success: false, message: access.error },
        { status: access.status }
      );
    }
    if (!mongoose.Types.ObjectId.isValid(voteId)) {
      return NextResponse.json(
        { success: false, message: 'Invalid ballot id' },
        { status: 400 }
      );
    }

    const body = await req.json();
    const candidateId = String(body?.candidateId || '');
    if (!mongoose.Types.ObjectId.isValid(candidateId)) {
      return NextResponse.json(
        { success: false, message: 'Select a valid candidate.' },
        { status: 400 }
      );
    }
    const ballot = await ElectionVote.findOne({
      _id: voteId,
      electionId: access.election._id,
    });
    if (!ballot) {
      return NextResponse.json(
        { success: false, message: 'Ballot not found' },
        { status: 404 }
      );
    }
    const post = access.election.posts.id(ballot.postId);
    if (!post?.candidates.id(candidateId)) {
      return NextResponse.json(
        { success: false, message: 'Candidate does not belong to this ballot post.' },
        { status: 400 }
      );
    }

    ballot.candidateId = candidateId;
    await ballot.save();
    await ElectionAuditLog.create({
      electionId: access.election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'anonymous_ballot_updated',
      details: 'Platform Owner updated an anonymous ballot.',
      metadata: { ballotId: String(ballot._id) },
    });
    return NextResponse.json({
      success: true,
      message: 'Anonymous ballot updated.',
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to update ballot' },
      { status: 500 }
    );
  }
}

export async function DELETE(_, { params }) {
  try {
    const session = await auth();
    const { id, voteId } = await params;
    await connect();
    const access = await authorizeOwner(session, id);
    if (access.error) {
      return NextResponse.json(
        { success: false, message: access.error },
        { status: access.status }
      );
    }
    if (!mongoose.Types.ObjectId.isValid(voteId)) {
      return NextResponse.json(
        { success: false, message: 'Invalid ballot id' },
        { status: 400 }
      );
    }

    const ballot = await ElectionVote.findOneAndDelete({
      _id: voteId,
      electionId: access.election._id,
    });
    if (!ballot) {
      return NextResponse.json(
        { success: false, message: 'Ballot not found' },
        { status: 404 }
      );
    }
    await ElectionAuditLog.create({
      electionId: access.election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'anonymous_ballot_deleted',
      details: 'Platform Owner deleted an anonymous ballot.',
      metadata: { ballotId: String(ballot._id) },
    });
    return NextResponse.json({
      success: true,
      message: 'Anonymous ballot deleted.',
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to delete ballot' },
      { status: 500 }
    );
  }
}

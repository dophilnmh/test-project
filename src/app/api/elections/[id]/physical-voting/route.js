import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import ElectionVote from '@/app/models/ElectionVote';
import { canManageElection, normalizeEmail } from '@/lib/elections';
import { isValidVoterPhone } from '@/lib/electionVoterSession';

export async function PATCH(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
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
    if (typeof body?.enabled !== 'boolean') {
      return NextResponse.json(
        { success: false, message: 'Choose whether to enable physical booth voting.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id);
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: "You cannot change this election's voting methods." },
        { status: 403 }
      );
    }
    if (
      !['draft', 'rejected', 'approved'].includes(election.status) ||
      election.votingStatus !== 'closed' ||
      election.openedAt ||
      (await ElectionVote.exists({ electionId: election._id }))
    ) {
      return NextResponse.json(
        { success: false, message: 'Voting methods are locked after the election opens.' },
        { status: 409 }
      );
    }
    if (
      body.enabled &&
      !election.physicalVotingEnabled &&
      election.voters.some((voter) => !String(voter.className || '').trim())
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Add a class for every registered voter before enabling physical booth voting.',
        },
        { status: 409 }
      );
    }
    if (
      !body.enabled &&
      election.voters.some(
        (voter) =>
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(voter.email || '')) ||
          !isValidVoterPhone(voter.phone)
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Physical booths cannot be disabled while voters without online contact details remain registered.',
        },
        { status: 409 }
      );
    }

    const updated = await Election.updateOne(
      {
        _id: election._id,
        status: { $in: ['draft', 'rejected', 'approved'] },
        votingStatus: 'closed',
        openedAt: null,
        physicalVotingEnabled: election.physicalVotingEnabled,
      },
      { $set: { physicalVotingEnabled: body.enabled } }
    );
    if (!updated.modifiedCount && election.physicalVotingEnabled !== body.enabled) {
      return NextResponse.json(
        { success: false, message: 'Election setup changed; refresh and try again.' },
        { status: 409 }
      );
    }

    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'physical_voting_setting_changed',
      details: `Physical booth voting was ${body.enabled ? 'enabled' : 'disabled'}.`,
      metadata: { physicalVotingEnabled: body.enabled },
    });

    return NextResponse.json({
      success: true,
      physicalVotingEnabled: body.enabled,
      message: `Physical booth voting ${body.enabled ? 'enabled' : 'disabled'}.`,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to update voting methods.' },
      { status: 500 }
    );
  }
}

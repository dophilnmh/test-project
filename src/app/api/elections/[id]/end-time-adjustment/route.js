import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  canApplyElectionEndTimeAdjustment,
  canRequestElectionEndTimeAdjustment,
} from '@/lib/electionEndTime';
import {
  isElectionSuperAdmin,
  isPlatformOwner,
  normalizeEmail,
} from '@/lib/elections';
import { syncElectionSchedule } from '@/lib/electionSchedule';

export async function POST(request, { params }) {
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

    const body = await request.json();
    const requestedEndAt = new Date(body?.requestedEndAt);
    const reason = String(body?.reason || '').trim();
    const details = String(body?.details || '').trim();
    if (
      Number.isNaN(requestedEndAt.getTime()) ||
      !['system_downtime', 'other'].includes(reason) ||
      details.length < 5 ||
      details.length > 1000
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Choose a reason and enter an explanation of 5 to 1000 characters with a valid proposed end time.',
        },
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
    if (
      session.user.role !== 'election_superadmin' ||
      !isElectionSuperAdmin(session.user, election)
    ) {
      return NextResponse.json(
        { success: false, message: 'Only the assigned Election Organizer can request an end-time adjustment.' },
        { status: 403 }
      );
    }

    await syncElectionSchedule(election);
    const now = new Date();
    if (!canRequestElectionEndTimeAdjustment(election, now)) {
      return NextResponse.json(
        {
          success: false,
          message: 'End-time adjustments can only be requested while voting is open and before its scheduled end.',
        },
        { status: 409 }
      );
    }
    if (requestedEndAt <= election.electionEndAt || requestedEndAt <= now) {
      return NextResponse.json(
        {
          success: false,
          message: 'The proposed end time must be later than the current scheduled end time.',
        },
        { status: 400 }
      );
    }
    if (
      election.endTimeAdjustmentRequests.some(
        (item) => item.status === 'pending'
      )
    ) {
      return NextResponse.json(
        { success: false, message: 'An end-time adjustment request is already awaiting Super Admin review.' },
        { status: 409 }
      );
    }

    const savedElection = await Election.findOneAndUpdate(
      {
        _id: election._id,
        status: 'activated',
        votingStatus: 'open',
        electionEndAt: election.electionEndAt,
        endTimeAdjustmentRequests: {
          $not: { $elemMatch: { status: 'pending' } },
        },
      },
      {
        $push: {
          endTimeAdjustmentRequests: {
            requestedEndAt,
            reason,
            details,
            requestedById: session.user.id || null,
            requestedByEmail: normalizeEmail(session.user.email),
          },
        },
      },
      { new: true }
    );
    if (!savedElection) {
      return NextResponse.json(
        { success: false, message: 'Election state changed or a request is already pending. Refresh and try again.' },
        { status: 409 }
      );
    }
    const savedRequest = savedElection.endTimeAdjustmentRequests.at(-1);
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'election_end_time_adjustment_requested',
      details: 'Election Organizer requested a scheduled end-time adjustment.',
      metadata: {
        requestId: String(savedRequest._id),
        requestedEndAt: requestedEndAt.toISOString(),
        reason,
        details,
      },
    });

    return NextResponse.json({
      success: true,
      message: 'End-time adjustment request sent to the Super Admin.',
      request: savedRequest,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to request an end-time adjustment.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user || !isPlatformOwner(session.user)) {
      return NextResponse.json(
        { success: false, message: 'Super Admin access required.' },
        { status: session?.user ? 403 : 401 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election ID.' },
        { status: 400 }
      );
    }
    const body = await request.json();
    const requestId = String(body?.requestId || '').trim();
    const action = String(body?.action || '').trim();
    const reviewNote = String(body?.reviewNote || '').trim();
    if (!mongoose.Types.ObjectId.isValid(requestId)) {
      return NextResponse.json(
        { success: false, message: 'Invalid adjustment request ID.' },
        { status: 400 }
      );
    }
    if (!['approve', 'reject'].includes(action)) {
      return NextResponse.json(
        { success: false, message: 'Choose approve or reject.' },
        { status: 400 }
      );
    }
    if (reviewNote.length > 1000 || (action === 'reject' && !reviewNote)) {
      return NextResponse.json(
        { success: false, message: 'A rejection note of up to 1000 characters is required.' },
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
    const adjustment = election.endTimeAdjustmentRequests.id(requestId);
    if (!adjustment || adjustment.status !== 'pending') {
      return NextResponse.json(
        { success: false, message: 'This request is no longer awaiting review.' },
        { status: 409 }
      );
    }

    let updateEndAt = false;
    let reopenAfterApproval = false;
    if (action === 'approve') {
      await syncElectionSchedule(election);
      const now = new Date();
      if (
        !canApplyElectionEndTimeAdjustment(
          election,
          adjustment.requestedEndAt,
          now
        )
      ) {
        return NextResponse.json(
          { success: false, message: 'This election is no longer eligible for an end-time extension.' },
          { status: 409 }
        );
      }
      updateEndAt = true;
      reopenAfterApproval = election.votingStatus === 'closed';
    }

    const update = {
      $set: {
        'endTimeAdjustmentRequests.$[request].status':
          action === 'approve' ? 'approved' : 'rejected',
        'endTimeAdjustmentRequests.$[request].reviewedByEmail':
          normalizeEmail(session.user.email),
        'endTimeAdjustmentRequests.$[request].reviewedAt': new Date(),
        'endTimeAdjustmentRequests.$[request].reviewNote': reviewNote,
      },
    };
    if (updateEndAt) {
      update.$set.electionEndAt = adjustment.requestedEndAt;
      if (reopenAfterApproval) {
        update.$set.votingStatus = 'open';
        update.$set.lifecycleStatus = 'active';
        update.$set.openedAt =
          election.openedAt || election.electionStartAt || election.electionDate;
        update.$set.closedAt = null;
      }
    }
    const filter = {
      _id: election._id,
      endTimeAdjustmentRequests: {
        $elemMatch: { _id: requestId, status: 'pending' },
      },
    };
    if (updateEndAt) {
      filter.status = 'activated';
      filter.electionEndAt = election.electionEndAt;
      if (reopenAfterApproval) {
        filter.votingStatus = 'closed';
        filter.lifecycleStatus = 'completed';
        filter.closedAt = election.electionEndAt;
      } else {
        filter.votingStatus = 'open';
        filter.electionEndAt = {
          $gt: new Date(),
          $eq: election.electionEndAt,
        };
      }
    }

    const updatedElection = await Election.findOneAndUpdate(filter, update, {
      new: true,
      arrayFilters: [{ 'request._id': requestId, 'request.status': 'pending' }],
    });
    if (!updatedElection) {
      return NextResponse.json(
        { success: false, message: 'Election state changed or this request was already reviewed. Refresh and try again.' },
        { status: 409 }
      );
    }
    const updatedRequest = updatedElection.endTimeAdjustmentRequests.id(requestId);
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: `election_end_time_adjustment_${action === 'approve' ? 'approved' : 'rejected'}`,
      details:
        action === 'approve'
          ? 'Super Admin approved an election end-time adjustment.'
          : 'Super Admin rejected an election end-time adjustment.',
      metadata: {
        requestId,
        requestedEndAt: adjustment.requestedEndAt.toISOString(),
        reviewNote,
      },
    });

    return NextResponse.json({
      success: true,
      message:
        action === 'approve'
          ? 'End-time adjustment approved.'
          : 'End-time adjustment rejected.',
      electionEndAt: updatedElection.electionEndAt,
      request: updatedRequest,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to review this adjustment request.' },
      { status: 500 }
    );
  }
}

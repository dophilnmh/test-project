import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  canApplyElectionEndTimeAdjustment,
  canRequestElectionEndTimeAdjustment,
  calculateExtendedEndTime,
  getElectionEndTimeAdjustmentWindow,
} from '@/lib/electionEndTime';
import {
  isElectionSuperAdmin,
  isPlatformOwner,
  normalizeEmail,
} from '@/lib/elections';
import { syncElectionSchedule } from '@/lib/electionSchedule';
import { sendMailSafe } from '@/lib/mailer';
import { formatEastAfricaDateTime } from '@/lib/dateTime';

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
    const requestedDuration = body?.requestedDuration;
    const durationUnit = String(body?.durationUnit || '').trim();
    const reason = String(body?.reason || '').trim();
    const details = String(body?.details || '').trim();
    if (
      !Number.isSafeInteger(requestedDuration) ||
      requestedDuration < 1 ||
      !['minutes', 'hours'].includes(durationUnit) ||
      !['system_downtime', 'other'].includes(reason) ||
      details.length < 5 ||
      details.length > 1000
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Enter a positive whole number of minutes or hours and a reason of 5 to 1000 characters.',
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
      !['election_superadmin', 'organizer'].includes(session.user.role) ||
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
    const originalEndAt = new Date(election.electionEndAt);
    const durationInMilliseconds =
      requestedDuration * (durationUnit === 'hours' ? 60 : 1) * 60 * 1000;
    if (!Number.isSafeInteger(durationInMilliseconds)) {
      return NextResponse.json(
        { success: false, message: 'The requested extension is too large.' },
        { status: 400 }
      );
    }
    const requestedEndAt = new Date(
      originalEndAt.getTime() + durationInMilliseconds
    );
    if (
      Number.isNaN(requestedEndAt.getTime()) ||
      requestedEndAt <= originalEndAt ||
      requestedEndAt <= now
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'The requested extension must produce a valid end time after the current scheduled end.',
        },
        { status: 400 }
      );
    }
    const dbSession = await mongoose.startSession();
    let savedElection;
    try {
      await dbSession.withTransaction(async () => {
        savedElection = await Election.findOneAndUpdate(
          {
            _id: election._id,
            status: 'activated',
            votingStatus: 'open',
            electionEndAt: election.electionEndAt,
          },
          {
            $push: {
              endTimeAdjustmentRequests: {
                requestedEndAt,
                originalEndAt,
                requestedDuration,
                durationUnit,
                reason,
                details,
                requestedById: session.user.id || null,
                requestedByName: String(session.user.name || '').trim(),
                requestedByEmail: normalizeEmail(session.user.email),
              },
            },
          },
          { new: true, session: dbSession }
        );
        if (!savedElection) return;

        const requestRecord = savedElection.endTimeAdjustmentRequests.at(-1);
        await ElectionAuditLog.create(
          [
            {
              electionId: election._id,
              actorId: String(session.user.id || ''),
              actorEmail: normalizeEmail(session.user.email),
              actorRole: String(session.user.role || ''),
              action: 'election_end_time_adjustment_requested',
              details: 'Election Organizer requested a scheduled end-time adjustment.',
              metadata: {
                requestId: String(requestRecord._id),
                originalEndAt: originalEndAt.toISOString(),
                requestedEndAt: requestedEndAt.toISOString(),
                requestedDuration,
                durationUnit,
                reason,
                details,
                requestedByName: String(session.user.name || '').trim(),
                requestedByEmail: normalizeEmail(session.user.email),
              },
            },
          ],
          { session: dbSession }
        );
      });
    } finally {
      await dbSession.endSession();
    }
    if (!savedElection) {
      return NextResponse.json(
        { success: false, message: 'Election state changed. Refresh and try again.' },
        { status: 409 }
      );
    }
    const savedRequest = savedElection.endTimeAdjustmentRequests.at(-1);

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
    if (action === 'extend') {
      const hours = body?.hours;
      const minutes = body?.minutes;
      if (!Number.isSafeInteger(hours) || hours < 0 ||
          !Number.isSafeInteger(minutes) || minutes < 0 ||
          !Number.isSafeInteger(hours * 60 + minutes) || hours * 60 + minutes < 1) {
        return NextResponse.json({ success: false, message: 'Enter valid whole hours and minutes with at least one minute in total.' }, { status: 400 });
      }
      await connect();
      const election = await Election.findById(id);
      if (!election) return NextResponse.json({ success: false, message: 'Election not found.' }, { status: 404 });
      await syncElectionSchedule(election);
      const now = new Date();
      const expectedEnd = new Date(body?.expectedEndAt || '');
      const newEnd = calculateExtendedEndTime(election.electionEndAt, hours * 60 + minutes, 'minutes');
      if (!newEnd || expectedEnd.getTime() !== new Date(election.electionEndAt).getTime() ||
          getElectionEndTimeAdjustmentWindow(election, now) !== 'ongoing') {
        return NextResponse.json({ success: false, message: 'The election is no longer running or its end time changed. Refresh and try again.' }, { status: 409 });
      }
      const dbSession = await mongoose.startSession();
      let updated;
      try {
        await dbSession.withTransaction(async () => {
          updated = await Election.findOneAndUpdate({
            _id: election._id, status: 'activated', votingStatus: 'open',
            lifecycleStatus: { $ne: 'completed' }, electionEndAt: { $eq: election.electionEndAt, $gt: now },
          }, { $set: { electionEndAt: newEnd } }, { new: true, session: dbSession });
          if (!updated) return;
          await ElectionAuditLog.create([{
            electionId: election._id, actorId: String(session.user.id || ''),
            actorEmail: normalizeEmail(session.user.email), actorRole: String(session.user.role || ''),
            action: 'election_end_time_adjusted',
            details: 'Super Admin extended the election end time.',
            metadata: { originalEndAt: election.electionEndAt.toISOString(), newEndAt: newEnd.toISOString(), hours, minutes },
          }], { session: dbSession });
        });
      } finally {
        await dbSession.endSession();
      }
      if (!updated) return NextResponse.json({ success: false, message: 'Election state changed. Refresh and try again.' }, { status: 409 });
      return NextResponse.json({ success: true, message: 'Election end time updated.', electionEndAt: updated.electionEndAt });
    }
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
    let approvedEndAt = null;
    let reviewAt = new Date();
    if (action === 'approve') {
      const expectedEndAt = new Date(body?.expectedEndAt || '');
      if (
        Number.isNaN(expectedEndAt.getTime()) ||
        expectedEndAt.getTime() !== new Date(election.electionEndAt).getTime()
      ) {
        return NextResponse.json(
          { success: false, message: 'The current end time changed. Refresh the request before approving.' },
          { status: 409 }
        );
      }
      approvedEndAt = calculateExtendedEndTime(
        election.electionEndAt,
        body?.approvedDuration,
        body?.approvedUnit
      );
      if (!approvedEndAt) {
        return NextResponse.json(
          { success: false, message: 'Enter a positive whole number of minutes or hours to add.' },
          { status: 400 }
        );
      }
      await syncElectionSchedule(election);
      reviewAt = new Date();
      if (
        !canApplyElectionEndTimeAdjustment(
          election,
          approvedEndAt,
          reviewAt
        )
      ) {
        return NextResponse.json(
          { success: false, message: 'Only upcoming or ongoing elections can receive an end-time extension.' },
          { status: 409 }
        );
      }
      updateEndAt = true;
    }

    const update = {
      $set: {
        'endTimeAdjustmentRequests.$[request].status':
          action === 'approve' ? 'approved' : 'rejected',
        'endTimeAdjustmentRequests.$[request].reviewedByEmail':
          normalizeEmail(session.user.email),
        'endTimeAdjustmentRequests.$[request].reviewedById':
          String(session.user.id || ''),
        'endTimeAdjustmentRequests.$[request].reviewedAt': reviewAt,
        'endTimeAdjustmentRequests.$[request].reviewNote': reviewNote,
      },
    };
    if (updateEndAt) {
      update.$set.electionEndAt = approvedEndAt;
      update.$set['endTimeAdjustmentRequests.$[request].approvedEndAt'] =
        approvedEndAt;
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
      filter.lifecycleStatus = { $ne: 'completed' };
      const adjustmentWindow = getElectionEndTimeAdjustmentWindow(
        election,
        reviewAt
      );
      if (adjustmentWindow === 'upcoming') {
        filter.votingStatus = 'closed';
        filter.closedAt = null;
        filter.$expr = {
          $gt: [
            { $ifNull: ['$electionStartAt', '$electionDate'] },
            reviewAt,
          ],
        };
      } else {
        filter.votingStatus = 'open';
        filter.$expr = {
          $and: [
            {
              $lte: [
                { $ifNull: ['$electionStartAt', '$electionDate'] },
                reviewAt,
              ],
            },
            { $gt: ['$electionEndAt', reviewAt] },
          ],
        };
      }
    }

    const requestReason = adjustment.reason;
    const organizerReason = adjustment.details;
    const originalEndAt = new Date(election.electionEndAt);
    const auditMetadata = {
      requestId,
      originalEndAt: originalEndAt.toISOString(),
      requestedEndAt: adjustment.requestedEndAt.toISOString(),
      requestedDuration: adjustment.requestedDuration || null,
      durationUnit: adjustment.durationUnit || '',
      requestReason,
      organizerReason,
      requestedById: String(adjustment.requestedById || ''),
      requestedByName: adjustment.requestedByName || '',
      requestedByEmail: adjustment.requestedByEmail,
      newEndAt: updateEndAt ? approvedEndAt.toISOString() : null,
      reviewedById: String(session.user.id || ''),
      reviewedByEmail: normalizeEmail(session.user.email),
      reviewedAt: reviewAt.toISOString(),
      approvedById: updateEndAt ? String(session.user.id || '') : '',
      approvedByEmail: updateEndAt
        ? normalizeEmail(session.user.email)
        : '',
      changedAt: updateEndAt ? reviewAt.toISOString() : null,
      reviewNote,
    };
    const dbSession = await mongoose.startSession();
    let updatedElection;
    try {
      await dbSession.withTransaction(async () => {
        updatedElection = await Election.findOneAndUpdate(filter, update, {
          new: true,
          arrayFilters: [
            { 'request._id': requestId, 'request.status': 'pending' },
          ],
          session: dbSession,
        });
        if (!updatedElection) return;

        await ElectionAuditLog.create(
          [
            {
              electionId: election._id,
              actorId: String(session.user.id || ''),
              actorEmail: normalizeEmail(session.user.email),
              actorRole: String(session.user.role || ''),
              action: `election_end_time_adjustment_${action === 'approve' ? 'approved' : 'rejected'}`,
              details:
                action === 'approve'
                  ? 'Super Admin approved an election end-time adjustment.'
                  : 'Super Admin rejected an election end-time adjustment.',
              metadata: auditMetadata,
            },
          ],
          { session: dbSession }
        );
      });
    } finally {
      await dbSession.endSession();
    }
    if (!updatedElection) {
      return NextResponse.json(
        { success: false, message: 'Election state changed or this request was already reviewed. Refresh and try again.' },
        { status: 409 }
      );
    }
    const updatedRequest = updatedElection.endTimeAdjustmentRequests.id(requestId);

    const notification = await sendMailSafe({
      to: adjustment.requestedByEmail,
      subject: `Election time extension ${action === 'approve' ? 'approved' : 'declined'}: ${election.electionName}`,
      text: [
        `Your election time extension request for "${election.electionName}" was ${action === 'approve' ? 'approved' : 'declined'} by the Super Admin.`,
        action === 'approve'
          ? `The election end date and time is now ${formatEastAfricaDateTime(approvedEndAt)}.`
          : '',
        reviewNote ? `Super Admin note: ${reviewNote}` : '',
        `Request reason: ${adjustment.details}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    });
    const notificationSentAt = notification.ok ? new Date() : null;
    let notificationTrackingError = '';
    try {
      const trackingUpdate = await Election.updateOne(
        {
          _id: election._id,
          'endTimeAdjustmentRequests._id': requestId,
        },
        {
          $set: {
            'endTimeAdjustmentRequests.$.notificationSentAt': notificationSentAt,
            'endTimeAdjustmentRequests.$.notificationError': notification.ok
              ? ''
              : String(notification.message || 'Notification delivery failed.').slice(
                  0,
                  500
                ),
          },
        }
      );
      if (!trackingUpdate.matchedCount) {
        notificationTrackingError =
          'The notification result could not be recorded on the request.';
      }
    } catch (trackingError) {
      console.error('Unable to record the election extension notification result:', trackingError);
      notificationTrackingError =
        trackingError.message || 'The notification result could not be recorded.';
    }

    const notificationMessage = notification.ok
      ? 'The organizer was notified by email.'
      : `The request status was saved, but the organizer notification could not be delivered: ${notification.message}`;

    return NextResponse.json({
      success: true,
      message:
        `${action === 'approve' ? 'End-time adjustment approved.' : 'End-time adjustment declined.'} ${notificationMessage}${
          notificationTrackingError
            ? ` ${notificationTrackingError}`
            : ''
        }`,
      electionEndAt: updatedElection.electionEndAt,
      request: {
        ...updatedRequest.toObject(),
        notificationSentAt,
        notificationError: notification.ok ? '' : notification.message,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to review this adjustment request.' },
      { status: 500 }
    );
  }
}

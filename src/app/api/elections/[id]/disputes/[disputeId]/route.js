import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import ElectionDispute from '@/app/models/ElectionDispute';
import ElectionDisputeEvidence from '@/app/models/ElectionDisputeEvidence';
import { getRequestMetadata } from '@/lib/activityLog';
import { isPlatformOwner } from '@/lib/elections';
import { canViewDispute, nextDisputeStage } from '@/lib/electionDisputeWorkflow';

export async function DELETE(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ success: false, message: 'Authentication required.' }, { status: 401 });
    const { id, disputeId } = await params;
    if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(disputeId)) {
      return NextResponse.json({ success: false, message: 'Invalid election or dispute ID.' }, { status: 400 });
    }
    await connect();
    const election = await Election.findById(id).select('_id electionSuperAdminId electionSuperAdminEmail').lean();
    const dispute = election && await ElectionDispute.findOne({ _id: disputeId, electionId: id }).lean();
    if (!dispute) return NextResponse.json({ success: false, message: 'Dispute not found.' }, { status: 404 });
    if (!canViewDispute(session.user, election, dispute)) {
      return NextResponse.json({ success: false, message: 'You cannot access this dispute.' }, { status: 403 });
    }
    const dbSession = await mongoose.startSession();
    let deleted;
    try {
      await dbSession.withTransaction(async () => {
        deleted = await ElectionDispute.findOneAndDelete({ _id: disputeId, electionId: id, workflowStage: dispute.workflowStage || null, status: dispute.status }, { session: dbSession });
        if (!deleted) return;
        await ElectionDisputeEvidence.deleteMany({ electionId: id, disputeId }, { session: dbSession });
        await ElectionAuditLog.create([{
          electionId: id, actorId: String(session.user.id || ''),
          actorEmail: String(session.user.email || '').trim().toLowerCase(),
          actorRole: String(session.user.role || ''), action: 'election_dispute_deleted',
          details: 'Dispute and its evidence deleted.', metadata: { disputeId },
          ...getRequestMetadata(request),
        }], { session: dbSession });
      });
    } finally {
      await dbSession.endSession();
    }
    if (!deleted) return NextResponse.json({ success: false, message: 'This dispute changed. Refresh and try again.' }, { status: 409 });
    return NextResponse.json({ success: true, message: 'Dispute deleted.' });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message || 'Unable to delete this dispute.' }, { status: 500 });
  }
}

export async function PATCH(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const { id, disputeId } = await params;
    if (
      !mongoose.Types.ObjectId.isValid(id) ||
      !mongoose.Types.ObjectId.isValid(disputeId)
    ) {
      return NextResponse.json(
        { success: false, message: 'Invalid election or dispute ID.' },
        { status: 400 }
      );
    }

    const body = await request.json();
    if (['forward', 'set_status'].includes(body?.action)) {
      await connect();
      const election = await Election.findById(id).select('_id electionSuperAdminId electionSuperAdminEmail').lean();
      const existing = election && await ElectionDispute.findOne({
        _id: disputeId, electionId: id,
      }).lean();
      if (!election || !existing) {
        return NextResponse.json({ success: false, message: 'Dispute not found.' }, { status: 404 });
      }
      if (!canViewDispute(session.user, election, existing)) {
        return NextResponse.json({ success: false, message: 'You cannot access this dispute.' }, { status: 403 });
      }
      const nextStage = body.action === 'forward'
        ? nextDisputeStage(session.user, election, existing)
        : null;
      if (body.action === 'forward' && !nextStage) {
        return NextResponse.json({ success: false, message: 'This dispute cannot be forwarded by your account.' }, { status: 409 });
      }
      if (body.action === 'set_status' && !['under_review', 'resolved'].includes(body.status)) {
        return NextResponse.json({ success: false, message: 'Choose Solving or Solved.' }, { status: 400 });
      }
      const filter = {
        _id: disputeId,
        electionId: id,
        workflowStage: existing.workflowStage || null,
        status: existing.status,
      };
      const changes = body.action === 'forward'
        ? { workflowStage: nextStage, forwardedAt: new Date() }
        : {
            status: body.status,
            reviewedById: String(session.user.id || ''),
            reviewedByEmail: String(session.user.email || '').trim().toLowerCase(),
            reviewedAt: new Date(),
          };
      const dbSession = await mongoose.startSession();
      let updated;
      try {
        await dbSession.withTransaction(async () => {
          updated = await ElectionDispute.findOneAndUpdate(filter, { $set: changes }, { new: true, session: dbSession });
          if (!updated) return;
          await ElectionAuditLog.create([{
            electionId: id,
            actorId: String(session.user.id || ''),
            actorEmail: String(session.user.email || '').trim().toLowerCase(),
            actorRole: String(session.user.role || ''),
            action: body.action === 'forward' ? 'election_dispute_forwarded' : `election_dispute_${body.status}`,
            details: body.action === 'forward'
              ? `Dispute forwarded from ${existing.workflowStage} to ${nextStage}.`
              : `Dispute marked ${body.status}.`,
            metadata: { disputeId, from: existing.workflowStage || '', to: nextStage || '', status: updated.status },
            ...getRequestMetadata(request),
          }], { session: dbSession });
        });
      } finally {
        await dbSession.endSession();
      }
      if (!updated) {
        return NextResponse.json({ success: false, message: 'This dispute changed. Refresh and try again.' }, { status: 409 });
      }
      return NextResponse.json({
        success: true,
        message: body.action === 'forward' ? 'Dispute forwarded.' : 'Dispute status updated.',
        dispute: updated,
      });
    }

    if (!isPlatformOwner(session.user)) {
      return NextResponse.json(
        { success: false, message: 'Platform Super Admin access required.' },
        { status: 403 }
      );
    }
    const status = String(body?.status || '').trim();
    const resolution = String(body?.resolution || '').trim();
    if (
      !['under_review', 'resolved', 'rejected'].includes(status) ||
      resolution.length > 2000 ||
      (['resolved', 'rejected'].includes(status) && resolution.length < 5)
    ) {
      return NextResponse.json(
        { success: false, message: 'Choose a valid review status; resolved or rejected cases require a 5–2000 character decision note.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select('_id');
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }

    const dbSession = await mongoose.startSession();
    let dispute;
    try {
      await dbSession.withTransaction(async () => {
        dispute = await ElectionDispute.findOneAndUpdate(
          {
            _id: disputeId,
            electionId: election._id,
            workflowStage: { $in: [null, 'superadmin'] },
            status: { $in: ['open', 'under_review'] },
          },
          {
            $set: {
              status,
              resolution,
              reviewedById: String(session.user.id || ''),
              reviewedByEmail: String(session.user.email || '')
                .trim()
                .toLowerCase(),
              reviewedAt: new Date(),
            },
          },
          { new: true, session: dbSession }
        );
        if (!dispute) return;

        await ElectionAuditLog.create(
          [
            {
              electionId: election._id,
              actorId: String(session.user.id || ''),
              actorEmail: String(session.user.email || '').trim().toLowerCase(),
              actorRole: String(session.user.role || ''),
              action: `election_dispute_${status}`,
              details: `Platform Super Admin changed dispute ${disputeId} to ${status}.`,
              metadata: {
                disputeId: String(dispute._id),
                resolution,
              },
              ...getRequestMetadata(request),
            },
          ],
          { session: dbSession }
        );
      });
    } finally {
      await dbSession.endSession();
    }

    if (!dispute) {
      return NextResponse.json(
        { success: false, message: 'This dispute is no longer open for review.' },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Dispute marked ${status.replaceAll('_', ' ')}.`,
      dispute,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to update this dispute.' },
      { status: 500 }
    );
  }
}

import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import ElectionDispute from '@/app/models/ElectionDispute';
import { getRequestMetadata } from '@/lib/activityLog';
import { isPlatformOwner } from '@/lib/elections';

export async function PATCH(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user || !isPlatformOwner(session.user)) {
      return NextResponse.json(
        { success: false, message: 'Platform Super Admin access required.' },
        { status: session?.user ? 403 : 401 }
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

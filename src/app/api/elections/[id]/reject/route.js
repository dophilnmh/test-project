import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { isPlatformOwner, normalizeEmail } from '@/lib/elections';

export async function POST(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }
    if (!isPlatformOwner(session.user)) {
      return NextResponse.json(
        { success: false, message: 'Platform Owner review is required.' },
        { status: 403 }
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
    const rejectionReason = String(body?.rejectionReason || '').trim();
    if (!rejectionReason || rejectionReason.length > 1000) {
      return NextResponse.json(
        {
          success: false,
          message: 'Provide a review reason of no more than 1000 characters.',
        },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findOneAndUpdate(
      { _id: id, status: 'pending_approval' },
      {
        $set: {
          status: 'rejected',
          lifecycleStatus: 'declined',
          rejectionReason,
        },
      },
      { new: true }
    ).lean();

    if (!election) {
      return NextResponse.json(
        {
          success: false,
          message: 'Election not found or it is no longer pending approval.',
        },
        { status: 409 }
      );
    }
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'election_returned_for_changes',
      details: rejectionReason,
    });
    const notification = await import('@/lib/mailer').then(({ sendMailSafe }) =>
      sendMailSafe({
        to: election.electionSuperAdminEmail,
        subject: `Election request declined: ${election.electionName}`,
        text: `Your election request for "${election.electionName}" was not approved.\n\nReview note: ${rejectionReason}\n\nYou may contact the System Owner if you have questions.`,
      })
    );

    return NextResponse.json({
      success: true,
      message: notification.ok
        ? 'Election declined and organizer notified.'
        : `Election declined. Notification could not be delivered: ${notification.message}`,
      election,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to reject election' },
      { status: 500 }
    );
  }
}

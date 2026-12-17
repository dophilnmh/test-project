import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import User from '@/app/models/User';
import { writeActivity } from '@/lib/activityLog';

const allowedStatuses = new Set(['pending', 'verified', 'rejected']);

export async function PATCH(req, { params }) {
  try {
    const session = await auth();
    if (session?.user?.role !== 'superadmin') {
      return NextResponse.json(
        { success: false, message: 'Super Admin access required.' },
        { status: 403 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid user id.' },
        { status: 400 }
      );
    }

    const body = await req.json();
    const status = String(body?.status || '').trim().toLowerCase();
    const note = String(body?.note || '').trim();
    if (!allowedStatuses.has(status)) {
      return NextResponse.json(
        { success: false, message: 'Select a valid verification status.' },
        { status: 400 }
      );
    }
    if (note.length > 1000) {
      return NextResponse.json(
        { success: false, message: 'Verification notes cannot exceed 1000 characters.' },
        { status: 400 }
      );
    }
    if (status === 'rejected' && !note) {
      return NextResponse.json(
        { success: false, message: 'Add a reason when rejecting verification.' },
        { status: 400 }
      );
    }

    await connect();
    const user = await User.findOneAndUpdate(
      { _id: id, role: 'election_superadmin' },
      {
        $set: {
          electionOrganizerVerificationStatus: status,
          electionOrganizerVerificationNote: note,
          electionOrganizerVerifiedAt:
            status === 'pending' ? null : new Date(),
          electionOrganizerVerifiedBy:
            status === 'pending' ? '' : String(session.user.email || ''),
        },
      },
      { new: true, runValidators: true }
    ).select(
      '_id email name electionOrganizerVerificationStatus electionOrganizerVerificationNote electionOrganizerVerifiedAt electionOrganizerVerifiedBy'
    );

    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Election organiser account not found.' },
        { status: 404 }
      );
    }

    await writeActivity({
      req,
      user: session.user,
      action: 'election_organizer_verification_updated',
      category: 'users',
      targetType: 'User',
      targetId: String(user._id),
      targetLabel: user.email || user.name || String(user._id),
      details: `Election organiser verification set to ${status}.`,
      metadata: { status, note },
    });

    return NextResponse.json({
      success: true,
      message: `Election organiser verification marked ${status}.`,
      verification: user,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error.message || 'Unable to update organiser verification.',
      },
      { status: 500 }
    );
  }
}

import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import User from '@/app/models/User';
import ElectionOrganizerKyc from '@/app/models/ElectionOrganizerKyc';
import { decryptKycValue } from '@/lib/organizerKyc';
import { writeActivity } from '@/lib/activityLog';

export const runtime = 'nodejs';

async function requireSuperAdmin() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'superadmin') {
    return {
      error: NextResponse.json(
        { success: false, message: 'Super Admin access required.' },
        { status: session?.user ? 403 : 401 }
      ),
    };
  }
  return { user: session.user };
}

export async function GET(request, { params }) {
  try {
    const authContext = await requireSuperAdmin();
    if (authContext.error) return authContext.error;
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid user ID.' },
        { status: 400 }
      );
    }

    await connect();
    const [user, record] = await Promise.all([
      User.findById(id).select('name email role').lean(),
      ElectionOrganizerKyc.findOne({ userId: id })
        .select(
          '+encryptedIdNumber status submittedAt reviewedAt reviewedByName reviewedByEmail reviewNote legalName country idType documentMimeType documentFileName documentSize'
        )
        .lean(),
    ]);
    if (!user || user.role !== 'election_superadmin') {
      return NextResponse.json(
        { success: false, message: 'Election organizer account not found.' },
        { status: 404 }
      );
    }
    if (!record) {
      return NextResponse.json(
        { success: false, message: 'This election organizer has not submitted KYC.' },
        { status: 404 }
      );
    }

    await writeActivity({
      req: request,
      user: authContext.user,
      action: 'election_organizer_kyc_viewed',
      category: 'users',
      targetType: 'User',
      targetId: id,
      targetLabel: user.email,
      details: 'Viewed private election organizer KYC details.',
      metadata: { kycStatus: record.status },
    });
    const response = NextResponse.json({
      success: true,
      user,
      kyc: {
        status: record.status,
        submittedAt: record.submittedAt,
        reviewedAt: record.reviewedAt,
        reviewedByName: record.reviewedByName,
        reviewedByEmail: record.reviewedByEmail,
        reviewNote: record.reviewNote,
        legalName: record.legalName,
        country: record.country,
        idType: record.idType,
        idNumber: decryptKycValue(record.encryptedIdNumber),
        documentMimeType: record.documentMimeType,
        documentFileName: record.documentFileName,
        documentSize: record.documentSize,
        documentUrl: `/api/admin/users/${id}/kyc/document`,
      },
    });
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load election organizer KYC.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request, { params }) {
  try {
    const authContext = await requireSuperAdmin();
    if (authContext.error) return authContext.error;
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid user ID.' },
        { status: 400 }
      );
    }
    const body = await request.json();
    const status = String(body?.status || '').trim();
    const reviewNote = String(body?.reviewNote || '').trim();
    if (!['approved', 'rejected'].includes(status)) {
      return NextResponse.json(
        { success: false, message: 'Choose approved or rejected.' },
        { status: 400 }
      );
    }
    if (reviewNote.length > 1000 || (status === 'rejected' && !reviewNote)) {
      return NextResponse.json(
        { success: false, message: 'A rejection reason of up to 1000 characters is required.' },
        { status: 400 }
      );
    }

    await connect();
    const user = await User.findById(id).select('name email role').lean();
    if (!user || user.role !== 'election_superadmin') {
      return NextResponse.json(
        { success: false, message: 'Election organizer account not found.' },
        { status: 404 }
      );
    }
    const record = await ElectionOrganizerKyc.findOneAndUpdate(
      { userId: id, status: 'pending' },
      {
        $set: {
          status,
          reviewNote,
          reviewedAt: new Date(),
          reviewedByName: String(authContext.user.name || '').trim(),
          reviewedByEmail: String(authContext.user.email || '').trim(),
        },
      },
      { new: true }
    ).select('status reviewNote reviewedAt');
    if (!record) {
      return NextResponse.json(
        { success: false, message: 'No pending KYC submission is available to review.' },
        { status: 409 }
      );
    }
    await writeActivity({
      req: request,
      user: authContext.user,
      action: `election_organizer_kyc_${status}`,
      category: 'users',
      targetType: 'User',
      targetId: id,
      targetLabel: user.email,
      details: `Election organizer KYC was ${status}.`,
      metadata: { kycStatus: status },
    });
    return NextResponse.json({
      success: true,
      message: `Election organizer KYC ${status}.`,
      kyc: record,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to review election organizer KYC.' },
      { status: 500 }
    );
  }
}

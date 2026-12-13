import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import User from '@/app/models/User';
import ElectionOrganizerKyc from '@/app/models/ElectionOrganizerKyc';
import { decryptKycDocument } from '@/lib/organizerKyc';
import { writeActivity } from '@/lib/activityLog';

export const runtime = 'nodejs';

export async function GET(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user || session.user.role !== 'superadmin') {
      return NextResponse.json(
        { success: false, message: 'Super Admin access required.' },
        { status: session?.user ? 403 : 401 }
      );
    }
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid user ID.' },
        { status: 400 }
      );
    }
    await connect();
    const user = await User.findById(id).select('email role').lean();
    if (!user || user.role !== 'election_superadmin') {
      return NextResponse.json(
        { success: false, message: 'Election organizer account not found.' },
        { status: 404 }
      );
    }
    const record = await ElectionOrganizerKyc.findOne({ userId: id }).select(
      '+document +documentIv +documentAuthTag documentMimeType documentFileName'
    );
    if (!record) {
      return NextResponse.json(
        { success: false, message: 'KYC document not found.' },
        { status: 404 }
      );
    }
    await writeActivity({
      req: request,
      user: session.user,
      action: 'election_organizer_kyc_document_accessed',
      category: 'users',
      targetType: 'User',
      targetId: id,
      targetLabel: user.email,
      details: 'Downloaded private election organizer identity document.',
    });
    const document = decryptKycDocument(record);
    return new NextResponse(document, {
      headers: {
        'Content-Type': record.documentMimeType,
        'Content-Disposition': `attachment; filename="${record.documentFileName.replace(/["\\\r\n]/g, '_')}"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to retrieve KYC document.' },
      { status: 500 }
    );
  }
}

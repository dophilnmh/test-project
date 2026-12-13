import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import OrganizerKyc from '@/app/models/OrganizerKyc';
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
        { success: false, message: 'Invalid organizer ID.' },
        { status: 400 }
      );
    }
    await connect();
    const record = await OrganizerKyc.findOne({ organizerId: id }).select(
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
      action: 'organizer_kyc_document_accessed',
      category: 'organizers',
      targetType: 'Organizer',
      targetId: id,
      targetLabel: id,
      details: 'Downloaded private organizer identity document.',
    });
    const document = decryptKycDocument(record);
    const response = new NextResponse(document, {
      headers: {
        'Content-Type': record.documentMimeType,
        'Content-Disposition': `attachment; filename="${record.documentFileName.replace(/["\\\r\n]/g, '_')}"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to retrieve KYC document.' },
      { status: 500 }
    );
  }
}

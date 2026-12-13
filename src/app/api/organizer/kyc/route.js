import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Organizer from '@/app/models/Organizer';
import OrganizerKyc from '@/app/models/OrganizerKyc';
import {
  decryptKycValue,
  detectKycDocumentType,
  encryptKycDocument,
  encryptKycValue,
  maskedKycIdNumber,
  ORGANIZER_KYC_ALLOWED_DOCUMENT_TYPES,
  ORGANIZER_KYC_MAX_DOCUMENT_BYTES,
  organizerKycSummary,
} from '@/lib/organizerKyc';

export const runtime = 'nodejs';
const MAX_KYC_REQUEST_BYTES = ORGANIZER_KYC_MAX_DOCUMENT_BYTES + 64 * 1024;

async function getOrganizerForSession() {
  const session = await auth();
  if (!session?.user?.email || session.user.role !== 'organizer') {
    return {
      error: NextResponse.json(
        { success: false, message: 'Organizer authentication required.' },
        { status: 401 }
      ),
    };
  }
  const organizer = await Organizer.findOne({
    email: String(session.user.email).trim().toLowerCase(),
  })
    .select('_id')
    .lean();
  if (!organizer) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Organizer account not found.' },
        { status: 404 }
      ),
    };
  }
  return { organizer };
}

export async function GET() {
  try {
    await connect();
    const authContext = await getOrganizerForSession();
    if (authContext.error) return authContext.error;
    const record = await OrganizerKyc.findOne({
      organizerId: authContext.organizer._id,
    })
      .select(
        'status submittedAt reviewedAt reviewNote legalName country idType +encryptedIdNumber'
      )
      .lean();
    return NextResponse.json({
      success: true,
      kyc: {
        ...organizerKycSummary(record),
        idNumber: record?.encryptedIdNumber
          ? maskedKycIdNumber(decryptKycValue(record.encryptedIdNumber))
          : '',
      },
    }, {
      headers: { 'Cache-Control': 'private, no-store, max-age=0' },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load KYC status.' },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > MAX_KYC_REQUEST_BYTES) {
      return NextResponse.json(
        { success: false, message: 'KYC submission must be no larger than 4 MB.' },
        { status: 413 }
      );
    }
    await connect();
    const authContext = await getOrganizerForSession();
    if (authContext.error) return authContext.error;

    const formData = await request.formData();
    const legalName = String(formData.get('legalName') || '').trim();
    const country = String(formData.get('country') || '').trim();
    const idType = String(formData.get('idType') || '').trim();
    const idNumber = String(formData.get('idNumber') || '').trim();
    const uploadedFile = formData.get('document');

    if (
      legalName.length < 2 ||
      legalName.length > 160 ||
      country.length < 2 ||
      country.length > 100 ||
      !['national_id', 'passport'].includes(idType) ||
      idNumber.length < 3 ||
      idNumber.length > 100 ||
      !uploadedFile ||
      typeof uploadedFile.arrayBuffer !== 'function'
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Enter legal name, country, ID type and number, and upload an identity document.',
        },
        { status: 400 }
      );
    }

    if (
      uploadedFile.size < 1 ||
      uploadedFile.size > ORGANIZER_KYC_MAX_DOCUMENT_BYTES
    ) {
      return NextResponse.json(
        { success: false, message: 'The identity document must be no larger than 4 MB.' },
        { status: 400 }
      );
    }

    const documentBuffer = Buffer.from(await uploadedFile.arrayBuffer());
    const documentType = detectKycDocumentType(documentBuffer);
    if (
      !documentType ||
      !ORGANIZER_KYC_ALLOWED_DOCUMENT_TYPES.includes(documentType) ||
      uploadedFile.type !== documentType
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Upload a valid JPEG, PNG, or PDF identity document.',
        },
        { status: 400 }
      );
    }

    const organizerId = new mongoose.Types.ObjectId(authContext.organizer._id);
    const existing = await OrganizerKyc.findOne({ organizerId })
      .select('status')
      .lean();
    if (existing?.status === 'pending') {
      return NextResponse.json(
        { success: false, message: 'Your KYC submission is awaiting review.' },
        { status: 409 }
      );
    }
    if (existing?.status === 'approved') {
      return NextResponse.json(
        { success: false, message: 'Your KYC is already approved.' },
        { status: 409 }
      );
    }

    const encryptedDocument = encryptKycDocument(documentBuffer);
    const documentFileName = String(uploadedFile.name || 'identity-document')
      .replace(/[^\w.-]/g, '_')
      .slice(-120);
    const update = {
      legalName,
      country,
      idType,
      encryptedIdNumber: encryptKycValue(idNumber),
      ...encryptedDocument,
      documentMimeType: documentType,
      documentFileName,
      documentSize: documentBuffer.length,
      status: 'pending',
      submittedAt: new Date(),
      reviewedAt: null,
      reviewedByName: '',
      reviewedByEmail: '',
      reviewNote: '',
    };
    const record = await OrganizerKyc.findOneAndUpdate(
      {
        organizerId,
        status: 'rejected',
      },
      { $set: update },
      { new: true, runValidators: true }
    );
    if (!record && existing) {
      return NextResponse.json(
        { success: false, message: 'KYC status changed; refresh and try again.' },
        { status: 409 }
      );
    }
    if (!record) {
      await OrganizerKyc.create({ organizerId, ...update });
    }

    return NextResponse.json({
      success: true,
      message: 'KYC submitted securely for Super Admin review.',
      kyc: { status: 'pending', submittedAt: update.submittedAt },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return NextResponse.json(
        { success: false, message: 'A KYC submission already exists; refresh and try again.' },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to submit KYC.' },
      { status: 500 }
    );
  }
}

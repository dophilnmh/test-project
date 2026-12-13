import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import User from '@/app/models/User';
import ElectionOrganizerKyc from '@/app/models/ElectionOrganizerKyc';
import {
  decryptKycValue,
  detectKycDocumentType,
  encryptKycDocument,
  encryptKycValue,
  maskedKycIdNumber,
  ORGANIZER_KYC_ALLOWED_DOCUMENT_TYPES,
  ORGANIZER_KYC_MAX_DOCUMENT_BYTES,
} from '@/lib/organizerKyc';

export const runtime = 'nodejs';
const MAX_KYC_REQUEST_BYTES = ORGANIZER_KYC_MAX_DOCUMENT_BYTES + 64 * 1024;

async function getElectionOrganizer() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== 'election_superadmin') {
    return {
      error: NextResponse.json(
        { success: false, message: 'Election organizer authentication required.' },
        { status: session?.user ? 403 : 401 }
      ),
    };
  }
  const user = await User.findById(session.user.id).select('_id role');
  if (!user || user.role !== 'election_superadmin') {
    return {
      error: NextResponse.json(
        { success: false, message: 'Election organizer account not found.' },
        { status: 404 }
      ),
    };
  }
  return { user };
}

export async function GET() {
  try {
    await connect();
    const authContext = await getElectionOrganizer();
    if (authContext.error) return authContext.error;
    const record = await ElectionOrganizerKyc.findOne({
      userId: authContext.user._id,
    })
      .select(
        'status submittedAt reviewedAt reviewNote legalName country idType +encryptedIdNumber'
      )
      .lean();
    const response = NextResponse.json({
      success: true,
      kyc: {
        status: record?.status || 'not_submitted',
        submittedAt: record?.submittedAt || null,
        reviewedAt: record?.reviewedAt || null,
        reviewNote: record?.reviewNote || '',
        legalName: record?.legalName || '',
        country: record?.country || '',
        idType: record?.idType || '',
        idNumber: record?.encryptedIdNumber
          ? maskedKycIdNumber(decryptKycValue(record.encryptedIdNumber))
          : '',
      },
    });
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return response;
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
    const authContext = await getElectionOrganizer();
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
        { success: false, message: 'Upload a valid JPEG, PNG, or PDF identity document.' },
        { status: 400 }
      );
    }

    const userId = new mongoose.Types.ObjectId(authContext.user._id);
    const existing = await ElectionOrganizerKyc.findOne({ userId })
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
    const update = {
      legalName,
      country,
      idType,
      encryptedIdNumber: encryptKycValue(idNumber),
      ...encryptedDocument,
      documentMimeType: documentType,
      documentFileName: String(uploadedFile.name || 'identity-document')
        .replace(/[^\w.-]/g, '_')
        .slice(-120),
      documentSize: documentBuffer.length,
      status: 'pending',
      submittedAt: new Date(),
      reviewedAt: null,
      reviewedByName: '',
      reviewedByEmail: '',
      reviewNote: '',
    };
    const record = await ElectionOrganizerKyc.findOneAndUpdate(
      { userId, status: 'rejected' },
      { $set: update },
      { new: true, runValidators: true }
    );
    if (!record && existing) {
      return NextResponse.json(
        { success: false, message: 'KYC status changed; refresh and try again.' },
        { status: 409 }
      );
    }
    if (!record) await ElectionOrganizerKyc.create({ userId, ...update });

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

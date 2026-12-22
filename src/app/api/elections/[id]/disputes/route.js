import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import ElectionDispute from '@/app/models/ElectionDispute';
import ElectionDisputeEvidence from '@/app/models/ElectionDisputeEvidence';
import {
  detectKycDocumentType,
  ORGANIZER_KYC_ALLOWED_DOCUMENT_TYPES,
  ORGANIZER_KYC_MAX_DOCUMENT_BYTES,
} from '@/lib/organizerKyc';
import { encryptDisputeEvidence } from '@/lib/electionDisputeEvidence';
import { getRequestMetadata } from '@/lib/activityLog';
import {
  canViewDispute,
  disputeRole,
} from '@/lib/electionDisputeWorkflow';

const MAX_EVIDENCE_FILES = 3;
const MAX_TOTAL_EVIDENCE_BYTES = 8 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_TOTAL_EVIDENCE_BYTES + 128 * 1024;
const DISPUTE_CATEGORIES = [
  'voting',
  'voter_register',
  'eligibility',
  'payment',
  'security',
  'other',
];

function canAccessDisputes(user, election) {
  return Boolean(disputeRole(user, election));
}

function safeFileName(value) {
  return String(value || 'evidence')
    .replace(/[^\w.-]/g, '_')
    .slice(-120);
}

async function loadElection(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  return Election.findById(id).select('_id electionName electionSuperAdminId electionSuperAdminEmail');
}

export async function GET(_, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    await connect();
    const election = await loadElection(id);
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    if (!canAccessDisputes(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot access disputes for this election.' },
        { status: 403 }
      );
    }

    const disputes = await ElectionDispute.find({ electionId: election._id })
      .sort({ createdAt: -1 })
      .lean();
    return NextResponse.json({
      success: true,
      disputes: disputes.filter((dispute) => canViewDispute(session.user, election, dispute)).map((dispute) => ({
        ...dispute,
        evidence: (dispute.evidence || []).map((item) => ({
          ...item,
          evidenceId: String(item.evidenceId),
        })),
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load election disputes.' },
      { status: 500 }
    );
  }
}

export async function POST(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > MAX_REQUEST_BYTES) {
      return NextResponse.json(
        { success: false, message: 'Dispute evidence must total 8 MB or less.' },
        { status: 413 }
      );
    }

    const { id } = await params;
    await connect();
    const election = await loadElection(id);
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    if (!canAccessDisputes(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'Only the assigned Election Organizer or a Platform Super Admin can file a dispute.' },
        { status: 403 }
      );
    }

    if (request.headers.get('content-type')?.includes('application/json')) {
      if (disputeRole(session.user, election) !== 'observer') {
        return NextResponse.json(
          { success: false, message: 'Only a branch observer can record a face-to-face dispute.' },
          { status: 403 }
        );
      }
      const body = await request.json();
      const title = String(body?.title || '').trim();
      const category = String(body?.category || '').trim();
      const statement = String(body?.statement || '').trim();
      if (
        title.length < 5 || title.length > 150 ||
        !DISPUTE_CATEGORIES.includes(category) ||
        statement.length < 20 || statement.length > 5000
      ) {
        return NextResponse.json(
          { success: false, message: 'Provide a title, category and a 20–5000 character statement.' },
          { status: 400 }
        );
      }
      const dbSession = await mongoose.startSession();
      let dispute;
      try {
        await dbSession.withTransaction(async () => {
          [dispute] = await ElectionDispute.create([{
            electionId: election._id,
            filedById: String(session.user.id || ''),
            filedByEmail: String(session.user.email || '').trim().toLowerCase(),
            filedByRole: session.user.role,
            branchName: String(session.user.branchName || '').trim(),
            workflowStage: 'observer',
            title,
            category,
            statement,
          }], { session: dbSession });
          await ElectionAuditLog.create([{
            electionId: election._id,
            actorId: String(session.user.id || ''),
            actorEmail: String(session.user.email || '').trim().toLowerCase(),
            actorRole: session.user.role,
            action: 'election_dispute_filed',
            details: 'Observer recorded a voter dispute.',
            metadata: { disputeId: String(dispute._id), category, branchName: dispute.branchName },
            ...getRequestMetadata(request),
          }], { session: dbSession });
        });
      } finally {
        await dbSession.endSession();
      }
      return NextResponse.json({ success: true, message: 'Dispute recorded. Forward it to the Branch Admin when ready.', dispute }, { status: 201 });
    }

    if (!['organizer', 'superadmin'].includes(disputeRole(session.user, election))) {
      return NextResponse.json(
        { success: false, message: 'Only the assigned Election Organizer or a Platform Super Admin can file this dispute.' },
        { status: 403 }
      );
    }
    const formData = await request.formData();
    const title = String(formData.get('title') || '').trim();
    const category = String(formData.get('category') || '').trim();
    const statement = String(formData.get('statement') || '').trim();
    const fileValues = formData.getAll('evidence');
    const files = fileValues.filter(
      (file) => file && typeof file !== 'string'
    );
    if (
      title.length < 5 ||
      title.length > 150 ||
      !DISPUTE_CATEGORIES.includes(category) ||
      statement.length < 20 ||
      statement.length > 5000 ||
      files.length < 1 ||
      files.length > MAX_EVIDENCE_FILES ||
      files.length !== fileValues.length
    ) {
      return NextResponse.json(
        { success: false, message: 'Provide a title, dispute category, a 20-5000 character statement, and 1-3 evidence files.' },
        { status: 400 }
      );
    }

    let totalBytes = 0;
    const evidence = [];
    for (const file of files) {
      if (
        typeof file.arrayBuffer !== 'function' ||
        file.size < 1 ||
        file.size > ORGANIZER_KYC_MAX_DOCUMENT_BYTES
      ) {
        return NextResponse.json(
          { success: false, message: 'Each evidence file must be no larger than 4 MB.' },
          { status: 400 }
        );
      }

      totalBytes += file.size;
      if (totalBytes > MAX_TOTAL_EVIDENCE_BYTES) {
        return NextResponse.json(
          { success: false, message: 'Dispute evidence must total 8 MB or less.' },
          { status: 400 }
        );
      }

      const content = Buffer.from(await file.arrayBuffer());
      const mimeType = detectKycDocumentType(content);
      if (
        !mimeType ||
        !ORGANIZER_KYC_ALLOWED_DOCUMENT_TYPES.includes(mimeType) ||
        file.type !== mimeType
      ) {
        return NextResponse.json(
          { success: false, message: 'Evidence must be a valid JPEG, PNG, or PDF file.' },
          { status: 400 }
        );
      }

      evidence.push({
        fileName: safeFileName(file.name),
        mimeType,
        size: content.length,
        sha256: createHash('sha256').update(content).digest('hex'),
        ...encryptDisputeEvidence(content),
      });
    }

    const dbSession = await mongoose.startSession();
    let dispute;
    try {
      await dbSession.withTransaction(async () => {
        [dispute] = await ElectionDispute.create(
          [
            {
              electionId: election._id,
              filedById: String(session.user.id || ''),
              filedByEmail: String(session.user.email || '').trim().toLowerCase(),
              filedByRole: String(session.user.role || ''),
              title,
              category,
              statement,
            },
          ],
          { session: dbSession }
        );
        const evidenceRecords = await ElectionDisputeEvidence.create(
          evidence.map((item) => ({
            electionId: election._id,
            disputeId: dispute._id,
            uploadedById: String(session.user.id || ''),
            uploadedByEmail: String(session.user.email || '').trim().toLowerCase(),
            ...item,
          })),
          { session: dbSession }
        );
        dispute.evidence = evidenceRecords.map((record) => ({
          evidenceId: record._id,
          fileName: record.fileName,
          mimeType: record.mimeType,
          size: record.size,
          sha256: record.sha256,
        }));
        await dispute.save({ session: dbSession });

        await ElectionAuditLog.create(
          [
            {
              electionId: election._id,
              actorId: String(session.user.id || ''),
              actorEmail: String(session.user.email || '').trim().toLowerCase(),
              actorRole: String(session.user.role || ''),
              action: 'election_dispute_filed',
              details: `Dispute filed: ${title}`,
              metadata: {
                disputeId: String(dispute._id),
                category,
                evidence: evidenceRecords.map((item) => ({
                  evidenceId: String(item._id),
                  fileName: item.fileName,
                  sha256: item.sha256,
                })),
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

    return NextResponse.json(
      {
        success: true,
        message: 'Dispute and encrypted evidence submitted for Super Admin review.',
        dispute,
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to file this election dispute.' },
      { status: 500 }
    );
  }
}

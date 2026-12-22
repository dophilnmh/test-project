import mongoose from 'mongoose';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import ElectionDispute from '@/app/models/ElectionDispute';
import ElectionDisputeEvidence from '@/app/models/ElectionDisputeEvidence';
import { decryptDisputeEvidence } from '@/lib/electionDisputeEvidence';
import { getRequestMetadata } from '@/lib/requestMetadata';
import {
  isElectionSuperAdmin,
  isPlatformOwner,
} from '@/lib/elections';
import { canViewDispute } from '@/lib/electionDisputeWorkflow';

function safeFileName(value) {
  return String(value || 'evidence').replace(/[^\w.-]/g, '_').slice(-120);
}

export async function GET(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const { id, disputeId, evidenceId } = await params;
    if (
      !mongoose.Types.ObjectId.isValid(id) ||
      !mongoose.Types.ObjectId.isValid(disputeId) ||
      !mongoose.Types.ObjectId.isValid(evidenceId)
    ) {
      return Response.json(
        { success: false, message: 'Invalid election, dispute, or evidence ID.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      '_id electionSuperAdminId electionSuperAdminEmail'
    );
    if (!election) {
      return Response.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    if (
      !isPlatformOwner(session.user) &&
      !(
        ['election_superadmin', 'organizer'].includes(session.user.role) &&
        isElectionSuperAdmin(session.user, election)
      )
    ) {
      return Response.json(
        { success: false, message: 'You cannot access evidence for this dispute.' },
        { status: 403 }
      );
    }

    const dispute = await ElectionDispute.findOne({
      _id: disputeId,
      electionId: election._id,
    }).select('_id workflowStage branchName');
    if (!dispute) {
      return Response.json(
        { success: false, message: 'Dispute not found.' },
        { status: 404 }
      );
    }
    if (!canViewDispute(session.user, election, dispute)) {
      return Response.json(
        { success: false, message: 'You cannot access evidence for this dispute.' },
        { status: 403 }
      );
    }

    const evidence = await ElectionDisputeEvidence.findOne({
      _id: evidenceId,
      disputeId: dispute._id,
      electionId: election._id,
    }).select(
      '+encryptedContent +contentIv +contentAuthTag fileName mimeType size'
    );
    if (!evidence) {
      return Response.json(
        { success: false, message: 'Evidence file not found.' },
        { status: 404 }
      );
    }

    const content = decryptDisputeEvidence(evidence);
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: String(session.user.email || '').trim().toLowerCase(),
      actorRole: String(session.user.role || ''),
      action: 'election_dispute_evidence_accessed',
      details: `Dispute evidence downloaded: ${evidence.fileName}.`,
      metadata: {
        disputeId: String(dispute._id),
        evidenceId: String(evidence._id),
        sha256: evidence.sha256,
      },
      ...getRequestMetadata(request),
    });
    return new Response(content, {
      headers: {
        'Content-Type': evidence.mimeType,
        'Content-Length': String(content.length),
        'Content-Disposition': `attachment; filename="${safeFileName(evidence.fileName)}"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return Response.json(
      { success: false, message: error.message || 'Unable to download evidence.' },
      { status: 500 }
    );
  }
}

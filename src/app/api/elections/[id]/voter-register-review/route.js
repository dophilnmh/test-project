import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { isPlatformOwner } from '@/lib/elections';
import { getVoterRegisterFingerprint } from '@/lib/electionVoterRegister';
import { decryptElectionSecret } from '@/lib/electionSecurity';
import { deliverApprovedVoterCodes } from '@/lib/electionVoterCodeDelivery';
import { sendSmsSafe } from '@/lib/sms';

async function requirePlatformOwner() {
  const session = await auth();
  if (!session?.user || !isPlatformOwner(session.user)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Super Admin access required.' },
        { status: session?.user ? 403 : 401 }
      ),
    };
  }
  return { user: session.user };
}

export async function GET(_, { params }) {
  try {
    const authContext = await requirePlatformOwner();
    if (authContext.error) return authContext.error;
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election ID.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id)
      .select(
        'electionName updatedAt physicalVotingEnabled voterRegisterStatus voterRegisterFingerprint voterRegisterReviewedAt voterRegisterReviewedBy voterRegisterReviewNote voters.name voters.membershipId voters.branch voters.className voters.identityNumber voters.phone'
      )
      .lean();
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    const fingerprintMatches =
      election.voterRegisterFingerprint ===
      getVoterRegisterFingerprint(election.voters);
    const response = NextResponse.json({
      success: true,
      register: {
        electionName: election.electionName,
        physicalVotingEnabled: election.physicalVotingEnabled,
        status: election.voterRegisterStatus,
        reviewedAt: election.voterRegisterReviewedAt,
        reviewedBy: election.voterRegisterReviewedBy,
        reviewNote: election.voterRegisterReviewNote,
        version: election.updatedAt,
        fingerprintMatches,
        voters: election.voters.map((voter) => ({
          name: voter.name,
          membershipId: voter.membershipId,
          branch: voter.branch || '',
          className: voter.className || '',
          identityNumber: voter.identityNumber || '',
          phone: voter.phone || '',
        })),
      },
    });
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load voter register.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request, { params }) {
  try {
    const authContext = await requirePlatformOwner();
    if (authContext.error) return authContext.error;
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election ID.' },
        { status: 400 }
      );
    }
    const body = await request.json();
    const status = String(body?.status || '').trim();
    const reviewNote = String(body?.reviewNote || '').trim();
    const version = new Date(body?.version || '');
    if (Number.isNaN(version.getTime())) {
      return NextResponse.json(
        { success: false, message: 'Reload the voter register before reviewing it.' },
        { status: 400 }
      );
    }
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
    if (status === 'approved' && body?.confirmedAgainstOfficialRoster !== true) {
      return NextResponse.json(
        {
          success: false,
          message: 'Confirm that the entries were checked against the institution’s official roster.',
        },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id)
      .select(
        'electionName status votingStatus voterRegisterStatus voterRegisterFingerprint voters.name voters.membershipId voters.branch voters.className voters.identityNumber'
      )
      .lean();
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    if (
      ['activated', 'completed'].includes(election.status) ||
      election.votingStatus !== 'closed' ||
      (await ElectionVote.exists({ electionId: id }))
    ) {
      return NextResponse.json(
        { success: false, message: 'The voter register cannot be reviewed after voting starts.' },
        { status: 409 }
      );
    }
    if (!election.voters.length) {
      return NextResponse.json(
        { success: false, message: 'Import a voter register before requesting approval.' },
        { status: 409 }
      );
    }
    const fingerprint = getVoterRegisterFingerprint(election.voters);
    const filter = {
      _id: id,
      updatedAt: version,
      voterRegisterStatus: { $in: ['pending_review', 'rejected'] },
      voterRegisterFingerprint: fingerprint,
      status: { $nin: ['activated', 'completed'] },
      votingStatus: 'closed',
    };
    const update = {
      $set: {
        voterRegisterStatus: status,
        voterRegisterReviewedAt: new Date(),
        voterRegisterReviewedBy: String(
          authContext.user.email || authContext.user.id || ''
        ),
        voterRegisterReviewNote:
          reviewNote ||
          'Compared against the institution’s official roster and approved.',
      },
    };
    const dbSession = await mongoose.startSession();
    let record;
    try {
      await dbSession.withTransaction(async () => {
        record = await Election.findOneAndUpdate(
          filter,
          update,
          { new: true, session: dbSession }
        ).select('electionName voterRegisterStatus voterRegisterReviewedAt voterRegisterReviewedBy voterRegisterReviewNote voters.name voters.membershipId voters.phone +voters.encryptedVotingCode');
        if (!record) return;
        await ElectionAuditLog.create(
          [{
            electionId: id,
            actorId: String(authContext.user.id || ''),
            actorEmail: String(authContext.user.email || ''),
            actorRole: String(authContext.user.role || ''),
            action: `voter_register_${status}`,
            details:
              status === 'approved'
                ? 'Voter register was checked against the institution’s official roster and approved.'
                : 'Voter register was rejected pending correction.',
            metadata: { reviewNote: record.voterRegisterReviewNote },
          }],
          { session: dbSession }
        );
      });
    } finally {
      await dbSession.endSession();
    }
    if (!record) {
      return NextResponse.json(
        {
          success: false,
          message: 'The register changed or is no longer awaiting review. Reload it before reviewing.',
        },
        { status: 409 }
      );
    }

    let delivery;
    let deliveryAuditError = '';
    if (status === 'approved') {
      const votingUrl = new URL(
        `/elections/${record._id}/vote`,
        process.env.NEXTAUTH_URL || new URL(request.url).origin
      ).toString();
      delivery = await deliverApprovedVoterCodes({
        voters: record.voters,
        electionName: record.electionName,
        votingUrl,
        decryptCode: decryptElectionSecret,
        sendSms: sendSmsSafe,
      });
      try {
        await ElectionAuditLog.create({
          electionId: id,
          actorId: String(authContext.user.id || ''),
          actorEmail: String(authContext.user.email || ''),
          actorRole: String(authContext.user.role || ''),
          action: 'voter_codes_sms_sent',
          details: `Voting-code SMS delivery succeeded for ${delivery.sent} voters; ${delivery.failed.length} failed and ${delivery.skipped} had no valid phone.`,
          metadata: { smsSent: delivery.sent, smsFailed: delivery.failed.length, failedMembershipIds: delivery.failed, smsSkipped: delivery.skipped },
        });
      } catch (error) {
        console.error('Unable to record voting-code SMS delivery:', error);
        deliveryAuditError = ' The SMS delivery audit record could not be saved.';
      }
    }
    return NextResponse.json({
      success: true,
      message: delivery
        ? `Voter register approved. SMS sent to ${delivery.sent} voters; ${delivery.failed.length} failed and ${delivery.skipped} had no valid phone. Failed deliveries can be retried from the voter directory.${deliveryAuditError}`
        : 'Voter register rejected.',
      delivery,
      register: {
        status: record.voterRegisterStatus,
        reviewedAt: record.voterRegisterReviewedAt,
        reviewedBy: record.voterRegisterReviewedBy,
        reviewNote: record.voterRegisterReviewNote,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to review voter register.' },
      { status: 500 }
    );
  }
}

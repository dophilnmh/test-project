import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { isPlatformOwner } from '@/lib/elections';
import { getVoterRegisterFingerprint } from '@/lib/electionVoterRegister';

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
        'electionName physicalVotingEnabled voterRegisterStatus voterRegisterFingerprint voterRegisterReviewedAt voterRegisterReviewedBy voterRegisterReviewNote voters.name voters.membershipId voters.branch voters.className voters.identityNumber'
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
        fingerprintMatches,
        voters: election.voters.map((voter) => ({
          name: voter.name,
          membershipId: voter.membershipId,
          branch: voter.branch || '',
          className: voter.className || '',
          identityNumber: voter.identityNumber || '',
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
    const record = await Election.findOneAndUpdate(
      {
        _id: id,
        voterRegisterStatus: { $in: ['pending_review', 'rejected'] },
        voterRegisterFingerprint: fingerprint,
        status: { $nin: ['activated', 'completed'] },
        votingStatus: 'closed',
      },
      {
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
      },
      { new: true }
    ).select('voterRegisterStatus voterRegisterReviewedAt voterRegisterReviewedBy voterRegisterReviewNote');
    if (!record) {
      return NextResponse.json(
        {
          success: false,
          message: 'The register changed or is no longer awaiting review. Reload it before reviewing.',
        },
        { status: 409 }
      );
    }

    await ElectionAuditLog.create({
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
    });
    return NextResponse.json({
      success: true,
      message: `Voter register ${status}.`,
      register: record,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to review voter register.' },
      { status: 500 }
    );
  }
}

import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { isPlatformOwner, normalizeEmail } from '@/lib/elections';
import {
  getElectionVotingWindow,
  syncElectionSchedule,
} from '@/lib/electionSchedule';
import { decryptElectionSecret } from '@/lib/electionSecurity';
import { isValidVoterPhone } from '@/lib/electionVoterSession';
import { sendSmsSafe } from '@/lib/sms';

export async function POST(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }

    const body = await req.json();
    const membershipId = String(body?.membershipId || '').trim();
    if (!membershipId || membershipId.length > 100) {
      return NextResponse.json(
        { success: false, message: 'Enter a valid Member No.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      '+voters.encryptedVotingCode'
    );
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    const branchScopedAccess = Boolean(
      session.user.role === 'branch_admin' &&
      String(session.user.electionId || '') === String(election._id) &&
      String(session.user.branchName || '').trim()
    );
    if (!isPlatformOwner(session.user) && !branchScopedAccess) {
      return NextResponse.json(
        { success: false, message: 'You cannot manage voter records.' },
        { status: 403 }
      );
    }
    if (election.voterRegisterStatus !== 'approved') {
      return NextResponse.json(
        { success: false, message: 'The voter register must be approved before voting codes can be sent.' },
        { status: 409 }
      );
    }

    const now = new Date();
    await syncElectionSchedule(election, now);
    const { endAt } = getElectionVotingWindow(election);
    if (
      election.status === 'completed' ||
      election.lifecycleStatus === 'completed' ||
      (endAt && now >= endAt)
    ) {
      return NextResponse.json(
        { success: false, message: 'Voting has ended. Resending codes is no longer available.' },
        { status: 409 }
      );
    }

    const voter = election.voters.find(
      (entry) =>
        (!branchScopedAccess ||
          String(entry.branch || '').trim() ===
            String(session.user.branchName || '').trim()) &&
        entry.membershipId.toLowerCase() === membershipId.toLowerCase()
    );
    if (!voter) {
      return NextResponse.json(
        { success: false, message: 'Voter not found.' },
        { status: 404 }
      );
    }
    if (!voter.phone || !isValidVoterPhone(voter.phone)) {
      return NextResponse.json(
        { success: false, message: 'This voter has no valid phone number on record.' },
        { status: 409 }
      );
    }
    if (!voter.encryptedVotingCode) {
      return NextResponse.json(
        { success: false, message: 'This voter has no resendable voting code.' },
        { status: 409 }
      );
    }

    const votingUrl = new URL(
      `/elections/${election._id}/vote`,
      process.env.NEXTAUTH_URL || new URL(req.url).origin
    ).toString();
    const delivery = await sendSmsSafe({
      phone: voter.phone,
      message: `Hello ${voter.name}, your voting code for ${election.electionName} is ${decryptElectionSecret(voter.encryptedVotingCode)}. Open the ballot here: ${votingUrl}. Keep your code private.`,
    });

    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'voter_code_resent',
      details: delivery.ok
        ? `Voting code and ballot link sent to a voter in branch ${voter.branch}.`
        : `Voting-code SMS delivery failed for a voter in branch ${voter.branch}.`,
      metadata: {
        membershipId: voter.membershipId,
        smsSent: delivery.ok,
      },
    });

    if (!delivery.ok) {
      return NextResponse.json(
        {
          success: false,
          message: delivery.message || 'Unable to send the voting code by SMS.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Voting code and ballot link sent to ${voter.phone}.`,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to resend the voting code.' },
      { status: 500 }
    );
  }
}

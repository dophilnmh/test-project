import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  canManageElection,
  isPlatformOwner,
  normalizeEmail,
} from '@/lib/elections';
import { decryptElectionSecret } from '@/lib/electionSecurity';

export async function POST(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }
    if (!isPlatformOwner(session.user)) {
      return NextResponse.json(
        { success: false, message: 'Only the Platform Owner can look up a voter code.' },
        { status: 403 }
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
        { success: false, message: 'Enter one valid Member No.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      '+voters.encryptedVotingCode'
    );
    if (!election || !canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot access this election.' },
        { status: 403 }
      );
    }
    if (election.status !== 'activated') {
      return NextResponse.json(
        { success: false, message: 'Voter code lookup is available for activated elections.' },
        { status: 409 }
      );
    }

    const voter = election.voters.find(
      (entry) =>
        entry.membershipId.toLowerCase() === membershipId.toLowerCase()
    );
    if (!voter || !voter.encryptedVotingCode) {
      return NextResponse.json(
        { success: false, message: 'Voter not found.' },
        { status: 404 }
      );
    }

    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'voter_code_lookup',
      details: `Platform Owner retrieved a voter code for branch ${voter.branch}.`,
      metadata: {
        membershipId: voter.membershipId,
        branch: voter.branch,
      },
    });

    return NextResponse.json(
      {
        success: true,
        voter: {
          name: voter.name,
          membershipId: voter.membershipId,
          branch: voter.branch,
          votingCode: decryptElectionSecret(voter.encryptedVotingCode),
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to look up voter code.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

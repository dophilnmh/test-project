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
import {
  makeWorkbookResponse,
  safeFileName,
} from '@/lib/electionWorkbookExports';

export async function GET(_, { params }) {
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
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot download voter codes.' },
        { status: 403 }
      );
    }

    const showFullCodes = isPlatformOwner(session.user);
    const rows = election.voters.map((voter) => [
      voter.name,
      voter.membershipId,
      voter.branch,
      voter.email,
      voter.phone || '',
      showFullCodes ? decryptElectionSecret(voter.encryptedVotingCode) : '(###)',
    ]);
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'voter_codes_exported',
      details: `Exported voter codes for ${election.voters.length} voters; ${
        showFullCodes ? 'full' : 'masked'
      } codes included.`,
      metadata: { voterCount: election.voters.length, codesMasked: !showFullCodes },
    });

    return makeWorkbookResponse(
      `${safeFileName(election.electionName)}-voter-codes.xlsx`,
      [
        { header: 'Name', key: 'name', width: 30 },
        { header: 'Member No', key: 'memberNo', width: 20 },
        { header: 'Branch', key: 'branch', width: 24 },
        { header: 'Email', key: 'email', width: 32 },
        { header: 'Phone', key: 'phone', width: 20 },
        { header: 'Voter voting code', key: 'code', width: 22 },
      ],
      rows
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to export voter codes' },
      { status: 500 }
    );
  }
}

import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  canManageElection,
  normalizeEmail,
} from '@/lib/elections';
import { provisionBranchAccounts, provisionVoterCode } from '@/lib/electionAccounts';
import { fingerprintElectionSecret } from '@/lib/electionSecurity';
import { parseVoterWorkbook } from '@/lib/electionWorkbook';

const MAX_WORKBOOK_SIZE = 10 * 1024 * 1024;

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

    const formData = await req.formData();
    const workbookFile = formData.get('file');
    if (
      !workbookFile ||
      typeof workbookFile.arrayBuffer !== 'function' ||
      !String(workbookFile.name || '').toLowerCase().endsWith('.xlsx')
    ) {
      return NextResponse.json(
        { success: false, message: 'Choose an .xlsx voter workbook.' },
        { status: 400 }
      );
    }
    if (workbookFile.size <= 0 || workbookFile.size > MAX_WORKBOOK_SIZE) {
      return NextResponse.json(
        { success: false, message: 'The workbook must be under 10 MB.' },
        { status: 413 }
      );
    }

    let voters;
    try {
      voters = await parseVoterWorkbook(
        Buffer.from(await workbookFile.arrayBuffer())
      );
    } catch (error) {
      return NextResponse.json(
        { success: false, message: error.message || 'Invalid voter workbook.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      '+voters.votingCodeHash +voters.votingCodeFingerprint +voters.encryptedVotingCode'
    );
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot manage this election.' },
        { status: 403 }
      );
    }
    if (
      !['draft', 'rejected'].includes(election.status) ||
      election.votingStatus !== 'closed' ||
      election.openedAt
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'The voter register can only be changed before approval.',
        },
        { status: 409 }
      );
    }
    if (await ElectionVote.exists({ electionId: election._id })) {
      return NextResponse.json(
        {
          success: false,
          message: 'The voter register is locked after ballots have been cast.',
        },
        { status: 409 }
      );
    }

    const existingVoters = new Map(
      election.voters.map((voter) => [
        String(voter.membershipId).toLowerCase(),
        voter.toObject(),
      ])
    );
    const reservedCodes = new Set(
      election.voters
        .map((voter) => voter.votingCodeFingerprint)
        .filter(Boolean)
    );
    const branchNames = new Map(
      election.branches.map((branch) => [
        String(branch).toLowerCase(),
        String(branch),
      ])
    );
    for (const voter of voters) {
      if (!branchNames.has(voter.branch.toLowerCase())) {
        branchNames.set(voter.branch.toLowerCase(), voter.branch);
      }
    }

    const importedBranches = [
      ...new Set(voters.map((voter) => branchNames.get(voter.branch.toLowerCase()))),
    ];
    const importedVoters = [];
    for (const row of voters) {
      const voter = {
        ...row,
        branch: branchNames.get(row.branch.toLowerCase()),
      };
      const previous = existingVoters.get(voter.membershipId.toLowerCase());
      if (previous?.votingCodeHash) {
        importedVoters.push({
          ...previous,
          ...voter,
          phone: voter.phone || previous.phone || '',
          votingCodeHash: previous.votingCodeHash,
          votingCodeFingerprint: previous.votingCodeFingerprint,
          encryptedVotingCode: previous.encryptedVotingCode,
          votedPosts: previous.votedPosts || [],
        });
      } else {
        const code = await provisionVoterCode(reservedCodes);
        importedVoters.push({
          ...voter,
          votingCodeHash: code.hash,
          votingCodeFingerprint: code.fingerprint,
          encryptedVotingCode: code.encryptedCode,
          votedPosts: [],
        });
      }
    }

    election.voters = importedVoters;
    election.branches = [
      ...new Map(
        [...election.branches, ...importedBranches].map((branch) => [
          String(branch).toLowerCase(),
          branch,
        ])
      ).values(),
    ];
    await election.save();

    let branchAccounts;
    try {
      branchAccounts = await provisionBranchAccounts(
        election,
        importedBranches
      );
    } catch (error) {
      return NextResponse.json(
        {
          success: false,
          message: `Voters were imported, but branch account provisioning failed: ${error.message}`,
        },
        { status: 500 }
      );
    }

    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'voter_register_imported',
      details: `Imported ${voters.length} voter records across ${importedBranches.length} branches.`,
      metadata: {
        voterCount: voters.length,
        branches: importedBranches,
        branchAccountCount: branchAccounts.length,
      },
    });

    return NextResponse.json({
      success: true,
      message: `Imported ${voters.length} voters and provisioned ${branchAccounts.length} branch accounts.`,
      voterCount: voters.length,
      branches: importedBranches,
      branchAccountCount: branchAccounts.length,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error.message || 'Unable to import voter workbook',
      },
      { status: 500 }
    );
  }
}

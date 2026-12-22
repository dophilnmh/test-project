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
import { parseVoterCsv, parseVoterWorkbook } from '@/lib/electionWorkbook';
import { isValidVoterPhone } from '@/lib/electionVoterSession';
import { markVoterRegisterPendingReview, saveVoterRegisterBeforeStart } from '@/lib/electionVoterRegister';
import { electionRegistrationClosedMessage, isCandidateRegistrationClosed } from '@/lib/electionSchedule';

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
      !/\.(xlsx|csv)$/i.test(String(workbookFile.name || ''))
    ) {
      return NextResponse.json(
        { success: false, message: 'Choose an .xlsx or .csv voter workbook.' },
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
      const fileBuffer = Buffer.from(await workbookFile.arrayBuffer());
      voters = String(workbookFile.name || '').toLowerCase().endsWith('.csv')
        ? parseVoterCsv(fileBuffer.toString('utf8'))
        : await parseVoterWorkbook(fileBuffer);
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
    if (isCandidateRegistrationClosed(election)) {
      return NextResponse.json(
        { success: false, message: electionRegistrationClosedMessage(election) },
        { status: 409 }
      );
    }
    if (
      !['draft', 'rejected', 'approved'].includes(election.status) ||
      election.votingStatus !== 'closed' ||
      election.openedAt
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'The voter register can only be changed before activation.',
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
    if (
      election.packageSnapshot?.voterLimit > 0 &&
      voters.length > election.packageSnapshot.voterLimit
    ) {
      return NextResponse.json(
        {
          success: false,
          message: `This package allows at most ${election.packageSnapshot.voterLimit} voters.`,
        },
        { status: 400 }
      );
    }
    if (
      election.physicalVotingEnabled &&
      voters.some(
        (voter) =>
          !voter.className ||
          Boolean(voter.email) !== Boolean(voter.phone)
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'With physical booth voting enabled, every voter needs a class; provide both email and phone for online delivery, or leave both blank for booth-only voters.',
        },
        { status: 400 }
      );
    }
    if (
      election.packageSnapshot?.packageId &&
      !election.physicalVotingEnabled &&
      voters.some(
        (voter) =>
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(voter.email) ||
          !isValidVoterPhone(voter.phone)
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Approved public requests require a valid email address and phone number for every voter.',
        },
        { status: 400 }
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
          email: voter.email || previous.email || '',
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
    markVoterRegisterPendingReview(election);
    await saveVoterRegisterBeforeStart(election);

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
        { status: error.code === 'ELECTION_REGISTRATION_CLOSED' ? 409 : 500 }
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
      message: `Imported ${voters.length} voters and provisioned ${branchAccounts.length} branch accounts. Voting-code SMS will be sent after Super Admin approval.`,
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

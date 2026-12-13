import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import User from '@/app/models/User';
import Organizer from '@/app/models/Organizer';
import { auth } from '@/app/auth';
import { sendMailSafe } from '@/lib/mailer';
import {
  candidateApplicationsForBranch,
  canViewElection,
  isBranchUser,
  isPlatformOwner,
  normalizeEmail,
  normalizeElectionPayload,
} from '@/lib/elections';
import { syncElectionSchedule } from '@/lib/electionSchedule';

function electionSummary(election, user) {
  if (!isBranchUser(user)) return election;
  return {
    _id: election._id,
    electionName: election.electionName,
    cooperativeName: election.cooperativeName,
    electionDate: election.electionDate,
    status: election.status,
    votingStatus: election.votingStatus,
    physicalVotingEnabled: election.physicalVotingEnabled,
    branchName: user.branchName,
    branches: [user.branchName],
    candidateApplications: candidateApplicationsForBranch(
      election.candidateApplications,
      user.branchName
    ),
  };
}

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }

    await connect();
    let query;
    if (isPlatformOwner(session.user)) {
      query = {};
    } else if (isBranchUser(session.user)) {
      query = { _id: session.user.electionId };
    } else if (session.user.role === 'election_superadmin') {
      query = {
        $or: [
          { electionSuperAdminId: session.user.id },
          { electionSuperAdminEmail: normalizeEmail(session.user.email) },
        ],
      };
    } else if (session.user.email) {
      query = { electionSuperAdminEmail: normalizeEmail(session.user.email) };
    } else {
      return NextResponse.json({ success: true, elections: [] });
    }

    const elections = await Election.find(query).sort({ createdAt: -1 });
    for (const election of elections) {
      await syncElectionSchedule(election);
    }
    return NextResponse.json({
      success: true,
      elections: elections
        .filter((election) => canViewElection(session.user, election))
        .map((election) =>
          electionSummary(election.toObject(), session.user)
        ),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load elections' },
      { status: 500 }
    );
  }
}

export async function POST(req) {
  let provisionedUserId = '';
  let createdElectionId = '';
  let assignedSuperAdminId = '';
  let assignedAccountType = 'user';
  try {
    const session = await auth();
    if (!session?.user?.email || !isPlatformOwner(session.user)) {
      return NextResponse.json(
        { success: false, message: 'Only the Platform Owner can create elections.' },
        { status: session?.user ? 403 : 401 }
      );
    }

    const body = await req.json();
    const normalized = normalizeElectionPayload(body);
    if (normalized.error) {
      return NextResponse.json(
        { success: false, message: normalized.error },
        { status: 400 }
      );
    }
    if (normalized.data.voters.length) {
      return NextResponse.json(
        {
          success: false,
          message: 'Upload voters from an .xlsx file after creating the election.',
        },
        { status: 400 }
      );
    }

    await connect();
    const electionSuperAdminEmail = normalized.data.electionSuperAdminEmail;
    let electionSuperAdmin = await User.findOne({
      $expr: {
        $eq: [{ $toLower: '$email' }, electionSuperAdminEmail],
      },
    });
    let existingOrganizer = null;

    if (electionSuperAdmin) {
      if (
        ['superadmin', 'admin', 'branch_admin', 'branch_observer'].includes(
          electionSuperAdmin.role
        )
      ) {
        return NextResponse.json(
          {
            success: false,
            message:
              'Use a member account or a dedicated Election Super Admin account. Platform and branch administrator accounts cannot be assigned.',
          },
          { status: 409 }
        );
      }
    } else {
      existingOrganizer = await Organizer.findOne({
        $expr: {
          $eq: [{ $toLower: '$email' }, electionSuperAdminEmail],
        },
      });
    }

    if (!electionSuperAdmin && existingOrganizer) {
      if (String(existingOrganizer.status || '').toLowerCase() === 'suspended') {
        return NextResponse.json(
          {
            success: false,
            message:
              'A suspended organizer account cannot be assigned.',
          },
          { status: 409 }
        );
      }
      electionSuperAdmin = existingOrganizer;
      assignedAccountType = 'organizer';
    } else if (!electionSuperAdmin) {
      const fullName = String(body?.electionSuperAdminName || '').trim();
      const [firstName, ...lastParts] = fullName.split(/\s+/).filter(Boolean);
      const lastName = lastParts.join(' ') || 'Election Admin';
      if (!firstName) {
        return NextResponse.json(
          {
            success: false,
            message: 'Enter the Election Super Admin name to create their account.',
          },
          { status: 400 }
        );
      }

      const username = String(body?.electionSuperAdminUsername || '').trim();
      const password = String(body?.electionSuperAdminPassword || '');
      if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) {
        return NextResponse.json(
          {
            success: false,
            message:
              'Choose a username of 3-30 letters, numbers, dots, underscores, or hyphens.',
          },
          { status: 400 }
        );
      }
      if (password.length < 12 || password.length > 128) {
        return NextResponse.json(
          {
            success: false,
            message: 'Choose a password between 12 and 128 characters.',
          },
          { status: 400 }
        );
      }
      const existingUsername = await User.findOne({
        $expr: {
          $eq: [{ $toLower: '$username' }, username.toLowerCase()],
        },
      }).select('_id');
      if (existingUsername) {
        return NextResponse.json(
          { success: false, message: 'That username is already in use.' },
          { status: 409 }
        );
      }

      electionSuperAdmin = await User.create({
        firstName,
        lastName,
        name: fullName,
        email: electionSuperAdminEmail,
        username,
        password: await bcrypt.hash(password, 12),
        role: 'election_superadmin',
        status: 'Active',
        registeredByAdmin: true,
      });
      provisionedUserId = String(electionSuperAdmin._id);
    }

    const election = await Election.create({
      ...normalized.data,
      voters: [],
      createdByEmail: normalizeEmail(session.user.email),
      electionSuperAdminId: electionSuperAdmin._id,
      electionSuperAdminEmail: normalizeEmail(electionSuperAdmin.email),
    });
    createdElectionId = String(election._id);
    assignedSuperAdminId = String(electionSuperAdmin._id);
    if (assignedAccountType === 'organizer') {
      await Organizer.updateOne(
        { _id: electionSuperAdmin._id },
        { $addToSet: { electionSuperAdminFor: election._id } }
      );
    } else {
      await User.updateOne(
        { _id: electionSuperAdmin._id },
        { $addToSet: { electionSuperAdminFor: election._id } }
      );
    }
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'election_created',
      details: 'Platform Owner created election setup.',
    });

    let emailSent = null;
    if (provisionedUserId) {
      const emailDelivery = await sendMailSafe({
        to: electionSuperAdminEmail,
        subject: `Election account details: ${election.electionName}`,
        text: [
          `An Election Super Admin account has been created for ${election.electionName}.`,
          `Login page: ${new URL('/login', process.env.NEXTAUTH_URL || new URL(req.url).origin).toString()}`,
          `Username: ${electionSuperAdmin.username}`,
          `Password: ${String(body?.electionSuperAdminPassword || '')}`,
          'For your security, change your password after signing in.',
        ].join('\n'),
      });
      emailSent = emailDelivery.ok;
    }

    return NextResponse.json(
      {
        success: true,
        election,
        newAccountCreated: Boolean(provisionedUserId),
        ...(provisionedUserId ? { username: electionSuperAdmin.username } : {}),
        emailSent,
        message: provisionedUserId
          ? emailSent
            ? 'Election created and the account login details were emailed.'
            : 'Election created, but the account email could not be delivered. Share the login details securely.'
          : 'Election created and assigned to the existing system account.',
      },
      { status: 201 }
    );
  } catch (error) {
    if (createdElectionId) {
      try {
        await Election.findByIdAndDelete(createdElectionId);
      } catch (cleanupError) {
        console.error(
          'Unable to remove the incomplete election setup:',
          cleanupError
        );
      }
      try {
        await ElectionAuditLog.deleteMany({ electionId: createdElectionId });
      } catch (cleanupError) {
        console.error('Unable to remove incomplete election audit entries:', cleanupError);
      }
      try {
        if (assignedAccountType === 'organizer') {
          await Organizer.updateOne(
            { _id: assignedSuperAdminId },
            { $pull: { electionSuperAdminFor: createdElectionId } }
          );
        } else {
          await User.updateOne(
            { _id: assignedSuperAdminId },
            { $pull: { electionSuperAdminFor: createdElectionId } }
          );
        }
      } catch (cleanupError) {
        console.error('Unable to clear the incomplete election assignment:', cleanupError);
      }
    }
    if (provisionedUserId) {
      try {
        await User.findByIdAndDelete(provisionedUserId);
      } catch (cleanupError) {
        console.error('Unable to remove the unassigned election account:', cleanupError);
      }
    }
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to create election' },
      { status: 500 }
    );
  }
}

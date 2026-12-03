import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import User from '@/app/models/User';
import Organizer from '@/app/models/Organizer';
import { sendMailSafe } from '@/lib/mailer';
import { generateTemporaryPassword } from '@/lib/electionSecurity';
import {
  duplicatePostsMessage,
  findDuplicatePostNames,
  isPlatformOwner,
  normalizeEmail,
} from '@/lib/elections';

async function rollbackElectionApproval(approval, user) {
  const rolledBack = await Election.findOneAndUpdate(
    {
      _id: approval.electionId,
      status: 'approved',
      activationCodeHash: approval.activationCodeHash,
    },
    {
      $set: {
        status: 'pending_approval',
        lifecycleStatus: 'pending_approval',
        approvedAt: null,
        approvedByEmail: '',
        electionSuperAdminId: approval.previousSuperAdminId,
        electionSuperAdminEmail: approval.organizerEmail,
      },
      $unset: {
        activationCodeHash: '',
        activationCodeExpiresAt: '',
      },
    },
    { new: true }
  );
  if (!rolledBack) return false;

  const accountModel = approval.accountType === 'organizer' ? Organizer : User;
  await accountModel.updateOne(
    { _id: approval.accountId },
    { $pull: { electionSuperAdminFor: approval.electionId } }
  );
  try {
    await ElectionAuditLog.create({
      electionId: approval.electionId,
      actorId: String(user.id || ''),
      actorEmail: normalizeEmail(user.email),
      actorRole: String(user.role || ''),
      action: 'election_approval_rolled_back',
      details: 'Approval was rolled back because organizer notification could not be completed.',
    });
  } catch (error) {
    console.error('Unable to record the election approval rollback:', error);
  }
  return true;
}

export async function POST(_, { params }) {
  let provisionedUserId = '';
  let approvalRollback = null;
  let approvalActor = null;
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
        { success: false, message: 'Platform Owner approval is required.' },
        { status: 403 }
      );
    }
    approvalActor = session.user;

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id' },
        { status: 400 }
      );
    }

    await connect();
    const pendingElection = await Election.findOne({
      _id: id,
      status: 'pending_approval',
    })
      .select('+requestAccessTokenHash');
    if (!pendingElection) {
      return NextResponse.json(
        {
          success: false,
          message: 'Election not found or it is no longer pending approval.',
        },
        { status: 409 }
      );
    }
    const duplicatePostNames = findDuplicatePostNames(pendingElection.posts);
    if (duplicatePostNames.length) {
      return NextResponse.json(
        { success: false, message: duplicatePostsMessage(duplicatePostNames) },
        { status: 409 }
      );
    }

    const activationCode = randomBytes(24).toString('hex').toUpperCase();
    const activationCodeHash = createHash('sha256')
      .update(activationCode)
      .digest('hex');
    const activationCodeExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const organizerEmail = normalizeEmail(pendingElection.electionSuperAdminEmail);
    let account =
      pendingElection.electionSuperAdminId
        ? await User.findById(pendingElection.electionSuperAdminId)
        : await User.findOne({
            $expr: { $eq: [{ $toLower: '$email' }, organizerEmail] },
          });
    let accountType = 'user';
    if (!account) {
      account = await Organizer.findOne({
        $expr: { $eq: [{ $toLower: '$email' }, organizerEmail] },
      });
      if (account) accountType = 'organizer';
    }

    let temporaryPassword = '';
    if (!account) {
      temporaryPassword = generateTemporaryPassword();
      const fullName = String(pendingElection.organizerName || 'Election Organizer')
        .trim()
        .split(/\s+/);
      account = await User.create({
        firstName: fullName[0] || 'Election',
        lastName: fullName.slice(1).join(' ') || 'Organizer',
        name: String(pendingElection.organizerName || 'Election Organizer'),
        email: organizerEmail,
        phone: String(pendingElection.organizerPhone || ''),
        password: await bcrypt.hash(temporaryPassword, 12),
        role: 'election_superadmin',
        status: 'Active',
        registeredByAdmin: true,
      });
      provisionedUserId = String(account._id);
    }

    if (
      accountType === 'user' &&
      ['superadmin', 'admin', 'branch_admin', 'branch_observer'].includes(
        account.role
      )
    ) {
      return NextResponse.json(
        { success: false, message: 'This email belongs to an account that cannot manage an election.' },
        { status: 409 }
      );
    }

    const election = await Election.findOneAndUpdate(
      { _id: id, status: 'pending_approval' },
      {
        $set: {
          status: 'approved',
          lifecycleStatus: 'approved',
          approvedAt: new Date(),
          approvedByEmail: normalizeEmail(session.user.email),
          activationCodeHash,
          activationCodeExpiresAt,
          electionSuperAdminId: account._id,
          electionSuperAdminEmail: organizerEmail,
        },
      },
      { new: true }
    ).lean();

    if (!election) {
      if (provisionedUserId) {
        await User.findOneAndDelete({
          _id: provisionedUserId,
          role: 'election_superadmin',
        });
        provisionedUserId = '';
      }
      return NextResponse.json(
        {
          success: false,
          message: 'Election not found or it is no longer pending approval.',
        },
        { status: 409 }
      );
    }
    approvalRollback = {
      electionId: election._id,
      activationCodeHash,
      accountId: account._id,
      accountType,
      previousSuperAdminId: pendingElection.electionSuperAdminId || null,
      organizerEmail,
    };
    if (accountType === 'organizer') {
      await Organizer.updateOne(
        { _id: account._id },
        { $addToSet: { electionSuperAdminFor: election._id } }
      );
    } else {
      await User.updateOne(
        { _id: account._id },
        { $addToSet: { electionSuperAdminFor: election._id } }
      );
    }
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'election_approved',
      details: 'Platform Owner approved the election, provisioned organizer access, and emailed a one-time activation code.',
      metadata: {
        organizerEmail,
        packageName: election.packageSnapshot?.name || '',
        amount: Number(election.packageSnapshot?.amount || 0),
        activationCodeExpiresAt: activationCodeExpiresAt.toISOString(),
      },
    });

    const applicationUrl = new URL(
      '/',
      process.env.NEXTAUTH_URL || 'http://localhost:3000'
    );
    const emailDelivery = await sendMailSafe({
      to: organizerEmail,
      subject: `Election request approved: ${pendingElection.electionName}`,
      text: [
        `Your election request has been approved.`,
        `Election: ${pendingElection.electionName}`,
        `Starts: ${new Date(pendingElection.electionStartAt || pendingElection.electionDate).toLocaleString()}`,
        ...(pendingElection.electionEndAt
          ? [`Ends: ${new Date(pendingElection.electionEndAt).toLocaleString()}`]
          : []),
        `Package: ${pendingElection.packageSnapshot?.name || 'Not specified'}`,
        `Agreed hosting amount: KES ${Number(pendingElection.packageSnapshot?.amount || 0).toLocaleString()}`,
        `Sign in at ${new URL('/login', applicationUrl).toString()}.`,
        ...(temporaryPassword
          ? [`Email: ${organizerEmail}`, `Temporary password: ${temporaryPassword}`, 'Change your password after signing in.']
          : ['Use your existing system account to sign in.']),
        `Election activation code: ${activationCode}`,
        `This code is specific to this election and expires in 7 days.`,
        `Request reference: ${pendingElection._id}`,
      ].join('\n'),
    });
    if (!emailDelivery.ok) {
      const rolledBack = await rollbackElectionApproval(
        approvalRollback,
        session.user
      );
      if (rolledBack && provisionedUserId) {
        await User.findOneAndDelete({
          _id: provisionedUserId,
          role: 'election_superadmin',
        });
        provisionedUserId = '';
      }
      approvalRollback = null;
      return NextResponse.json(
        {
          success: false,
          message: rolledBack
            ? `Approval email was not delivered, so the request remains pending: ${emailDelivery.message}`
            : `Approval email was not delivered and the election state changed concurrently. Contact the System Owner: ${emailDelivery.message}`,
        },
        { status: 502 }
      );
    }

    approvalRollback = null;
    provisionedUserId = '';
    return NextResponse.json({
      success: true,
      message: 'Election approved. Organizer credentials and the election-specific activation code were emailed.',
      activationCode,
      election,
      ...(temporaryPassword ? { temporaryPassword } : {}),
    });
  } catch (error) {
    if (approvalRollback) {
      try {
        const rolledBack = await rollbackElectionApproval(
          approvalRollback,
          approvalActor || {}
        );
        if (!rolledBack) provisionedUserId = '';
      } catch (rollbackError) {
        console.error('Unable to roll back election approval:', rollbackError);
        provisionedUserId = '';
      }
    }
    if (provisionedUserId) {
      try {
        await User.findOneAndDelete({
          _id: provisionedUserId,
          role: 'election_superadmin',
        });
      } catch (cleanupError) {
        console.error('Unable to remove an unassigned election organizer account:', cleanupError);
      }
    }
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to approve election' },
      { status: 500 }
    );
  }
}

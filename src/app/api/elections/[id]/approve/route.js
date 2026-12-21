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
import { sendSmsSafe } from '@/lib/sms';
import { formatEastAfricaDateTime } from '@/lib/dateTime';
import { generateTemporaryPassword } from '@/lib/electionSecurity';
import {
  duplicatePostsMessage,
  findDuplicatePostNames,
  isPlatformOwner,
  normalizeEmail,
} from '@/lib/elections';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}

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
    const signInUrl = new URL('/login', applicationUrl).toString();
    const forgotPasswordUrl = new URL(
      '/forgot-password',
      applicationUrl
    ).toString();
    const emailDelivery = await sendMailSafe({
      to: organizerEmail,
      subject: `Election request approved: ${pendingElection.electionName}`,
      html: [
        '<div style="background:#f4f7fb;padding:32px 16px;font-family:Arial,sans-serif;color:#172033">',
        '<div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e3e8f0;border-radius:16px;overflow:hidden">',
        '<div style="background:#123a68;padding:24px 28px;color:#ffffff">',
        '<p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;text-transform:uppercase">NimblyPolls Election Hosting</p>',
        '<h1 style="margin:0;font-size:24px">Your request is approved</h1>',
        '</div>',
        '<div style="padding:28px">',
        `<p style="margin:0 0 20px;line-height:1.6">Hello ${escapeHtml(pendingElection.organizerName || 'Organizer')}, your election request has been approved.</p>`,
        '<div style="padding:16px;border:1px solid #e3e8f0;border-radius:12px;background:#f8fafc">',
        `<p style="margin:0 0 8px"><strong>Election:</strong> ${escapeHtml(pendingElection.electionName)}</p>`,
        `<p style="margin:0 0 8px"><strong>Package:</strong> ${escapeHtml(pendingElection.packageSnapshot?.name || 'Not specified')}</p>`,
        `<p style="margin:0"><strong>Hosting amount:</strong> KES ${Number(pendingElection.packageSnapshot?.amount || 0).toLocaleString()}</p>`,
        '</div>',
        '<h2 style="margin:24px 0 8px;font-size:17px">Sign-in details</h2>',
        `<p style="margin:0 0 8px">Email: <strong>${escapeHtml(organizerEmail)}</strong></p>`,
        temporaryPassword
          ? `<p style="margin:0 0 8px">Temporary password: <strong>${escapeHtml(temporaryPassword)}</strong></p><p style="margin:0 0 16px;color:#536176">Change this password after signing in.</p>`
          : `<p style="margin:0 0 16px;color:#536176">This email is linked to an existing account, so no new password was issued. Sign in with that account's password, or <a href="${escapeHtml(forgotPasswordUrl)}">reset your password</a> if you do not know it.</p>`,
        `<p style="margin:0 0 20px"><a href="${escapeHtml(signInUrl)}" style="display:inline-block;background:#1769aa;color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:bold">Sign in to your account</a></p>`,
        '<p style="margin:0 0 20px;color:#536176">The election activation code below is not your login password.</p>',
        '<h2 style="margin:24px 0 8px;font-size:17px">Election activation code</h2>',
        `<p style="margin:0 0 8px"><code style="display:inline-block;padding:10px 12px;background:#f1f5f9;border-radius:8px">${escapeHtml(activationCode)}</code></p>`,
        '<p style="margin:0 0 20px;color:#536176">This code is specific to this election and expires in 7 days.</p>',
        `<p style="margin:0;color:#536176;font-size:13px">Request reference: ${escapeHtml(String(pendingElection._id))}</p>`,
        '</div></div></div>',
      ].join(''),
      text: [
        `Your election request has been approved.`,
        `Election: ${pendingElection.electionName}`,
        `Starts: ${formatEastAfricaDateTime(pendingElection.electionStartAt || pendingElection.electionDate)}`,
        ...(pendingElection.electionEndAt
          ? [`Ends: ${formatEastAfricaDateTime(pendingElection.electionEndAt)}`]
          : []),
        `Package: ${pendingElection.packageSnapshot?.name || 'Not specified'}`,
        `Agreed hosting amount: KES ${Number(pendingElection.packageSnapshot?.amount || 0).toLocaleString()}`,
        `Sign in at ${signInUrl}.`,
        ...(temporaryPassword
          ? [`Email: ${organizerEmail}`, `Temporary password: ${temporaryPassword}`, 'Change your password after signing in.']
          : [
              'No new password was issued because this email is linked to an existing account.',
              `Use that account password, or reset it at ${forgotPasswordUrl}.`,
            ]),
        'The election activation code is not your login password.',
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
    let smsDelivery;
    try {
      smsDelivery = await sendSmsSafe({
        phone: pendingElection.organizerPhone,
        message:
          'NimblyPolls: Your election request is approved. Check your email for sign-in instructions and election activation details.',
      });
    } catch (smsError) {
      console.error('Election approval SMS failed:', smsError);
      smsDelivery = { ok: false, message: 'SMS delivery failed' };
    }

    return NextResponse.json({
      success: true,
      message: smsDelivery.ok
        ? 'Election approved. Sign-in details and the activation code were emailed; an SMS confirmation was sent.'
        : `Election approved and sign-in details emailed, but SMS confirmation failed: ${typeof smsDelivery.message === 'string' ? smsDelivery.message : 'SMS delivery failed'}.`,
      activationCode,
      election,
      smsSent: smsDelivery.ok,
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

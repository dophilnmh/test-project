import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { getSMSBalance, hasSMSCredits } from '@/lib/smsBalance';
import { sendMailSafe } from '@/lib/mailer';
import { formatEastAfricaDateTime } from '@/lib/dateTime';
import { generateNumericCode } from '@/lib/electionSecurity';
import {
  canManageElection,
  normalizeEmail,
} from '@/lib/elections';
import {
  getElectionVotingWindow,
  syncElectionSchedule,
} from '@/lib/electionSchedule';

async function writeControlAudit(election, user, action, details, metadata = {}) {
  await ElectionAuditLog.create({
    electionId: election._id,
    actorId: String(user.id || ''),
    actorEmail: normalizeEmail(user.email),
    actorRole: String(user.role || ''),
    action,
    details,
    metadata,
  });
}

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
    const action = String(body?.action || '');
    if (!['open', 'request_close', 'close'].includes(action)) {
      return NextResponse.json(
        { success: false, message: 'Choose open, request_close, or close.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id);
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found' },
        { status: 404 }
      );
    }
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot control this election.' },
        { status: 403 }
      );
    }
    await syncElectionSchedule(election);
    if (election.status !== 'activated') {
      return NextResponse.json(
        { success: false, message: 'Activate the election before opening it.' },
        { status: 409 }
      );
    }

    if (action === 'request_close') {
      const email = normalizeEmail(body?.email);
      if (!email || email !== normalizeEmail(session.user.email)) {
        return NextResponse.json(
          {
            success: false,
            message: 'Enter the email address for your signed-in account.',
          },
          { status: 400 }
        );
      }
      if (election.votingStatus !== 'open') {
        return NextResponse.json(
          { success: false, message: 'Election is not open.' },
          { status: 409 }
        );
      }

      const code = generateNumericCode(6);
      const codeHash = createHash('sha256').update(code).digest('hex');
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      const requestUpdate = await Election.updateOne(
        { _id: election._id, votingStatus: 'open' },
        {
          $set: {
            closeConfirmationCodeHash: codeHash,
            closeConfirmationExpiresAt: expiresAt,
            closeConfirmationFailedAttempts: 0,
          },
        }
      );
      if (!requestUpdate.modifiedCount) {
        return NextResponse.json(
          { success: false, message: 'Election was closed before a code could be sent.' },
          { status: 409 }
        );
      }
      const delivery = await sendMailSafe({
        to: email,
        subject: `Election close confirmation: ${election.electionName}`,
        text: `Your election close confirmation code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`,
      });
      if (!delivery.ok) {
        await Election.updateOne(
          { _id: election._id, closeConfirmationCodeHash: codeHash },
          {
            $unset: {
              closeConfirmationCodeHash: '',
              closeConfirmationExpiresAt: '',
            },
            $set: { closeConfirmationFailedAttempts: 0 },
          }
        );
        return NextResponse.json(
          {
            success: false,
            message: `Unable to send the close confirmation code: ${delivery.message}`,
          },
          { status: 502 }
        );
      }
      await writeControlAudit(
        election,
        session.user,
        'election_close_confirmation_sent',
        'Election close confirmation code was emailed.',
        { email }
      );
      return NextResponse.json({
        success: true,
        message: 'Close confirmation code sent to your signed-in email.',
      });
    }

    if (action === 'close') {
      const email = normalizeEmail(body?.email);
      const code = String(body?.code || '').trim();
      const confirmation = String(body?.confirmation || '');
      if (
        email !== normalizeEmail(session.user.email) ||
        !/^\d{6}$/.test(code) ||
        confirmation !== 'CONFIRM'
      ) {
        return NextResponse.json(
          {
            success: false,
            message:
              'Enter your signed-in email, the six-digit email code, and CONFIRM.',
          },
          { status: 400 }
        );
      }
      if (election.votingStatus !== 'open') {
        return NextResponse.json(
          { success: false, message: 'Election is already closed.' },
          { status: 409 }
        );
      }

      const codeHash = createHash('sha256').update(code).digest('hex');
      const closedAt = new Date();
      const closedElection = await Election.findOneAndUpdate(
        {
          _id: election._id,
          status: 'activated',
          votingStatus: 'open',
          closeConfirmationCodeHash: codeHash,
          closeConfirmationExpiresAt: { $gt: closedAt },
          closeConfirmationFailedAttempts: { $lt: 5 },
        },
        {
          $set: {
            votingStatus: 'closed',
            closedAt,
            lifecycleStatus: 'completed',
          },
          $unset: {
            closeConfirmationCodeHash: '',
            closeConfirmationExpiresAt: '',
          },
        },
        { new: true }
      );
      if (!closedElection) {
        const failedAttempt = await Election.updateOne(
          {
            _id: election._id,
            votingStatus: 'open',
            closeConfirmationCodeHash: { $exists: true },
            closeConfirmationFailedAttempts: { $lt: 5 },
          },
          { $inc: { closeConfirmationFailedAttempts: 1 } }
        );
        if (failedAttempt.modifiedCount) {
          await Election.updateOne(
            {
              _id: election._id,
              closeConfirmationFailedAttempts: { $gte: 5 },
            },
            {
              $unset: {
                closeConfirmationCodeHash: '',
                closeConfirmationExpiresAt: '',
              },
            }
          );
        }
        return NextResponse.json(
          {
            success: false,
            message: 'Close code is invalid, expired, or has reached its attempt limit.',
          },
          { status: 400 }
        );
      }
      await writeControlAudit(
        closedElection,
        session.user,
        'election_closed',
        'Election voting was closed after email code confirmation.',
        { closedAt: closedAt.toISOString() }
      );
      return NextResponse.json({
        success: true,
        message: 'Election completed. Voting has stopped. Results will be released once hosting payment is confirmed.',
        votingStatus: 'closed',
      });
    }

    if (election.votingStatus === action) {
      return NextResponse.json(
        { success: false, message: `Election is already ${action}.` },
        { status: 409 }
      );
    }

    if (action === 'open') {
      const { startAt, endAt } = getElectionVotingWindow(election);
      const now = new Date();
      if (startAt && now < startAt) {
        return NextResponse.json(
          {
            success: false,
            message: `Voting will open automatically at ${formatEastAfricaDateTime(startAt)}.`,
          },
          { status: 409 }
        );
      }
      if (endAt && now >= endAt) {
        return NextResponse.json(
          { success: false, message: 'The scheduled election end time has passed.' },
          { status: 409 }
        );
      }
      let smsBalance;
      try {
        smsBalance = await getSMSBalance();
      } catch (error) {
        return NextResponse.json(
          {
            success: false,
            message: `SMS balance must be verified before opening the election. ${error.message}`,
          },
          { status: 503 }
        );
      }
      if (!hasSMSCredits(smsBalance)) {
        return NextResponse.json(
          {
            success: false,
            message:
              'This election cannot go live because the SMS balance is zero. Top up SMS credits to deliver voter codes, then try again.',
          },
          { status: 409 }
        );
      }
    }

    election.votingStatus = action;
    if (action === 'open') {
      election.openedAt = new Date();
      election.closedAt = null;
    }
    await election.save();
    await writeControlAudit(
      election,
      session.user,
      'election_opened',
      'Election voting was opened.',
      { openedAt: election.openedAt?.toISOString() || '' }
    );

    return NextResponse.json({
      success: true,
      message: 'Election opened.',
      votingStatus: election.votingStatus,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to control election' },
      { status: 500 }
    );
  }
}

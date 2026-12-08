import { createHash, randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionDeleteOtp from '@/app/models/ElectionDeleteOtp';
import ElectionVote from '@/app/models/ElectionVote';
import { sendMailSafe } from '@/lib/mailer';
import {
  canManageElection,
  normalizeEmail,
} from '@/lib/elections';

function hashCode(code) {
  return createHash('sha256').update(String(code)).digest('hex');
}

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

export async function POST(_, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }
    if (!session.user.email) {
      return NextResponse.json(
        { success: false, message: 'An account email is required to receive the OTP.' },
        { status: 400 }
      );
    }

    const email = normalizeEmail(session.user.email);
    if (!email) {
      return NextResponse.json(
        { success: false, message: 'A valid account email is required to receive the OTP.' },
        { status: 400 }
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
    const election = await Election.findById(id).lean();

    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    if (!canManageElection(session.user, election)) {
      return NextResponse.json(
        { success: false, message: 'You cannot delete this election.' },
        { status: 403 }
      );
    }
    if (
      !['draft', 'pending_approval', 'approved', 'rejected'].includes(
        election.status
      )
    ) {
      return NextResponse.json(
        { success: false, message: 'Only elections awaiting activation can be deleted.' },
        { status: 409 }
      );
    }
    if (
      election.votingStatus !== 'closed' ||
      election.openedAt ||
      (await ElectionVote.exists({ electionId: election._id }))
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'An election with voting activity cannot be deleted.',
        },
        { status: 409 }
      );
    }

    const otp = String(randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const otpRecord = await ElectionDeleteOtp.findOneAndUpdate(
      { electionId: id, email },
      {
        electionId: id,
        email,
        codeHash: hashCode(otp),
        attempts: 0,
        expiresAt,
        usedAt: null,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const mail = await sendMailSafe({
      to: email,
      subject: `Election delete OTP: ${election.electionName}`,
      html: [
        '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033">',
        '<h2>Confirm election deletion</h2>',
        '<p>Use this one-time code to permanently delete the election setup.</p>',
        `<p><strong>Election:</strong> ${escapeHtml(election.electionName)}</p>`,
        `<p style="font-size:24px;letter-spacing:5px"><strong>${otp}</strong></p>`,
        '<p>This code expires in 30 minutes and can be used once.</p>',
        '</div>',
      ].join(''),
      text: [
        `Election delete OTP for ${election.electionName}: ${otp}.`,
        'It expires in 30 minutes and can be used once.',
      ].join(' '),
    });

    if (!mail.ok) {
      await ElectionDeleteOtp.updateOne(
        { _id: otpRecord._id, usedAt: null },
        { $set: { usedAt: new Date() } }
      );
      return NextResponse.json(
        { success: false, message: mail.message || 'Unable to send OTP email' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'A deletion OTP was sent to your account email.',
      expiresAt,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to send delete OTP' },
      { status: 500 }
    );
  }
}

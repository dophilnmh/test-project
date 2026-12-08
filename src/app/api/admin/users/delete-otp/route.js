import { createHash, randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import User from '@/app/models/User';
import UserDeleteOtp from '@/app/models/UserDeleteOtp';
import { sendMailSafe } from '@/lib/mailer';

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

export async function POST(req) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }
    if (String(session.user.role || '').toLowerCase() !== 'superadmin') {
      return NextResponse.json(
        { success: false, message: 'Superadmin access required.' },
        { status: 403 }
      );
    }

    const email = String(session.user.email || '').trim().toLowerCase();
    if (!email) {
      return NextResponse.json(
        { success: false, message: 'A superadmin email is required to receive the OTP.' },
        { status: 400 }
      );
    }
    const body = await req.json();
    const userId = String(body?.userId || '').trim();
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return NextResponse.json(
        { success: false, message: 'A valid user is required.' },
        { status: 400 }
      );
    }
    if (String(session.user.id || '') === userId) {
      return NextResponse.json(
        { success: false, message: 'You cannot delete your own account.' },
        { status: 400 }
      );
    }

    await connect();
    const user = await User.findById(userId).select(
      'name firstName lastName email role'
    ).lean();
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'User not found.' },
        { status: 404 }
      );
    }

    const otp = String(randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const otpRecord = await UserDeleteOtp.findOneAndUpdate(
      { userId, email },
      {
        userId,
        email,
        codeHash: hashCode(otp),
        attempts: 0,
        expiresAt,
        usedAt: null,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    const displayName =
      user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim();
    const mail = await sendMailSafe({
      to: email,
      subject: `User deletion OTP: ${displayName || user.email || userId}`,
      html: [
        '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033">',
        '<h2>Confirm user deletion</h2>',
        '<p>Use this one-time code to permanently delete this user account.</p>',
        `<p><strong>User:</strong> ${escapeHtml(displayName || user.email || userId)}</p>`,
        `<p><strong>Role:</strong> ${escapeHtml(user.role || 'member')}</p>`,
        `<p style="font-size:24px;letter-spacing:5px"><strong>${otp}</strong></p>`,
        '<p>This code expires in 30 minutes and can be used once.</p>',
        '</div>',
      ].join(''),
      text: [
        `User deletion OTP for ${displayName || user.email || userId} (${user.role || 'member'}): ${otp}.`,
        'It expires in 30 minutes and can be used once.',
      ].join(' '),
    });

    if (!mail.ok) {
      await UserDeleteOtp.updateOne(
        { _id: otpRecord._id, usedAt: null },
        { $set: { usedAt: new Date() } }
      );
      return NextResponse.json(
        { success: false, message: mail.message || 'Unable to send OTP email.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `A deletion OTP was sent to ${email}.`,
      expiresAt,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to send delete OTP.' },
      { status: 500 }
    );
  }
}

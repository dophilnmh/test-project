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
    const targetIds = Array.isArray(body?.userIds)
      ? body.userIds.map((id) => String(id || '').trim())
      : [String(body?.userId || '').trim()];
    if (
      !targetIds.length ||
      targetIds.length > 50 ||
      new Set(targetIds).size !== targetIds.length ||
      targetIds.some((id) => !mongoose.Types.ObjectId.isValid(id))
    ) {
      return NextResponse.json(
        { success: false, message: 'Select between 1 and 50 valid users.' },
        { status: 400 }
      );
    }
    if (targetIds.includes(String(session.user.id || ''))) {
      return NextResponse.json(
        { success: false, message: 'You cannot delete your own account.' },
        { status: 400 }
      );
    }

    await connect();
    const users = await User.find({ _id: { $in: targetIds } })
      .select('name firstName lastName email role username')
      .lean();
    if (users.length !== targetIds.length) {
      return NextResponse.json(
        { success: false, message: 'One or more selected users were not found.' },
        { status: 404 }
      );
    }

    const otp = String(randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const codeHash = hashCode(otp);
    await UserDeleteOtp.bulkWrite(
      targetIds.map((userId) => ({
        updateOne: {
          filter: { userId, email },
          update: {
            $set: {
              userId,
              email,
              codeHash,
              attempts: 0,
              expiresAt,
              usedAt: null,
            },
          },
          upsert: true,
        },
      }))
    );
    const userNames = users.map((user) => {
      const name =
        user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim();
      return name || user.email || user.username || String(user._id);
    });
    const usersHtml = users
      .map((user, index) => {
        const name = userNames[index];
        return `<li>${escapeHtml(name)} (${escapeHtml(user.role || 'member')})</li>`;
      })
      .join('');
    const usersText = users
      .map((user, index) => `${userNames[index]} (${user.role || 'member'})`)
      .join(', ');
    const mail = await sendMailSafe({
      to: email,
      subject: `User deletion OTP for ${users.length} account${users.length === 1 ? '' : 's'}`,
      html: [
        '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033">',
        '<h2>Confirm user account deletion</h2>',
        `<p>Use this one-time code to permanently delete the following ${users.length} account${users.length === 1 ? '' : 's'}:</p>`,
        `<ul>${usersHtml}</ul>`,
        `<p style="font-size:24px;letter-spacing:5px"><strong>${otp}</strong></p>`,
        '<p>This code expires in 30 minutes and can be used once.</p>',
        '</div>',
      ].join(''),
      text: [
        `User deletion OTP for ${users.length} account(s): ${usersText}. Code: ${otp}.`,
        'It expires in 30 minutes and can be used once.',
      ].join(' '),
    });

    if (!mail.ok) {
      await UserDeleteOtp.updateMany(
        { userId: { $in: targetIds }, email, codeHash, usedAt: null },
        { $set: { usedAt: new Date() } }
      );
      return NextResponse.json(
        { success: false, message: mail.message || 'Unable to send OTP email.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `A deletion OTP for ${users.length} account${users.length === 1 ? '' : 's'} was sent to ${email}.`,
      expiresAt,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to send delete OTP.' },
      { status: 500 }
    );
  }
}

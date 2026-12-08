import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import connect from '@/app/utils/db';
import User from '@/app/models/User';
import UserDeleteOtp from '@/app/models/UserDeleteOtp';
import { auth } from '@/app/auth';
import { sendMailSafe } from '@/lib/mailer';
import { writeActivity } from '@/lib/activityLog';

const ALLOWED_ROLES = ['admin', 'finance', 'superadmin'];
const ALLOWED_PAGE_SIZES = [10, 15, 20, 50];

function ensureSuperadmin(session) {
  return String(session?.user?.role || '').toLowerCase() === 'superadmin';
}

function ensureAdmin(session) {
  return ['admin', 'superadmin'].includes(
    String(session?.user?.role || '').toLowerCase()
  );
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

export async function GET(req) {
  try {
    const session = await auth();
    if (!ensureAdmin(session)) {
      return NextResponse.json(
        { success: false, message: 'Admin access required' },
        { status: 403 }
      );
    }

    await connect();
    const url = new URL(req.url);
    const requestedPage = Number.parseInt(url.searchParams.get('page') || '1', 10);
    const requestedPageNumber = Number.isFinite(requestedPage)
      ? Math.max(1, requestedPage)
      : 1;
    const requestedPageSize = Number(
      url.searchParams.get('pageSize') || '20'
    );
    if (!ALLOWED_PAGE_SIZES.includes(requestedPageSize)) {
      return NextResponse.json(
        { success: false, message: 'Page size must be 10, 15, 20, or 50.' },
        { status: 400 }
      );
    }
    const search = String(url.searchParams.get('q') || '').trim().slice(0, 100);
    const role = String(url.searchParams.get('role') || 'all')
      .trim()
      .toLowerCase();
    const status = String(url.searchParams.get('status') || 'all')
      .trim()
      .toLowerCase();
    const login = String(url.searchParams.get('login') || 'all')
      .trim()
      .toLowerCase();
    const validRoles = [
      'member',
      'admin',
      'finance',
      'superadmin',
      'organizer',
      'branch_admin',
      'branch_observer',
    ];
    if (
      (role !== 'all' && !validRoles.includes(role)) ||
      !['all', 'active', 'suspended', 'pending'].includes(status) ||
      !['all', 'has-login', 'never'].includes(login)
    ) {
      return NextResponse.json(
        { success: false, message: 'One or more user filters are invalid.' },
        { status: 400 }
      );
    }

    const filter = {};
    if (role !== 'all') filter.role = role;
    if (status !== 'all') {
      filter.status = new RegExp(`^${escapeRegex(status)}$`, 'i');
    }
    if (login === 'has-login') filter.lastLoginAt = { $ne: null };
    if (login === 'never') {
      filter.$or = [
        { lastLoginAt: null },
        { lastLoginAt: { $exists: false } },
      ];
    }
    if (search) {
      const searchRegex = new RegExp(escapeRegex(search), 'i');
      const searchFields = [
        { name: searchRegex },
        { firstName: searchRegex },
        { lastName: searchRegex },
        { email: searchRegex },
        { username: searchRegex },
        { phone: searchRegex },
        { membershipNumber: searchRegex },
        { branchName: searchRegex },
        { lastLoginLocation: searchRegex },
      ];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: searchFields }];
        delete filter.$or;
      } else {
        filter.$or = searchFields;
      }
    }

    const pageSize = requestedPageSize;
    const total = await User.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPageNumber, totalPages);
    const users = await User.find(filter)
      .sort({ registrationDate: -1, createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .select(
        'name firstName lastName email username phone role status notificationPhone registrationDate createdAt registeredByAdmin lastLoginAt lastLoginLocation'
      )
      .lean();

    return NextResponse.json({
      success: true,
      users,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
      },
      filters: { q: search, role, status, login },
      currentUserId: String(session.user.id || ''),
      currentUserRole: String(session.user.role || ''),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load users' },
      { status: 500 }
    );
  }
}

export async function POST(req) {
  try {
    const session = await auth();
    if (!ensureAdmin(session)) {
      return NextResponse.json(
        { success: false, message: 'Admin access required' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const firstName = String(body?.firstName || '').trim();
    const lastName = String(body?.lastName || '').trim();
    const email = String(body?.email || '')
      .trim()
      .toLowerCase();
    const password = String(body?.password || '');
    const role = String(body?.role || '')
      .trim()
      .toLowerCase();
    const phone = String(body?.phone || '').trim();

    if (
      !firstName ||
      !lastName ||
      !email ||
      !password ||
      !ALLOWED_ROLES.includes(role) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'First name, last name, email, password and a valid access level are required',
        },
        { status: 400 }
      );
    }

    if (role === 'superadmin' && !ensureSuperadmin(session)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Only the superadmin can create another superadmin.',
        },
        { status: 403 }
      );
    }

    await connect();

    const existing = await User.findOne({
      $expr: { $eq: [{ $toLower: '$email' }, email] },
    });
    if (existing) {
      return NextResponse.json(
        { success: false, message: 'A user already exists with this email' },
        { status: 409 }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      firstName,
      lastName,
      name: `${firstName} ${lastName}`.trim(),
      email,
      password: hashedPassword,
      role,
      phone,
      status: 'Active',
      registeredByAdmin: true,
      notificationEmailEnabled: true,
      notificationSmsEnabled: false,
      notificationPhone: phone,
    });

    const mailResult = await sendMailSafe({
      to: user.email,
      subject: 'Your NimblyPolls staff account has been created',
      html: `
        <div style="font-family:Arial,sans-serif;line-height:1.6;color:#111;">
          <h2>Hello ${escapeHtml(user.firstName)},</h2>
          <p>A ${role} account has been created for you on NimblyPolls.</p>
          <p><strong>Email:</strong> ${escapeHtml(user.email)}</p>
          <p><strong>Access level:</strong> ${role}</p>
          <p>Please use the credentials shared by the superadmin to sign in.</p>
        </div>
      `,
      text: `Hello ${user.firstName}, a ${role} account has been created for you on NimblyPolls. Email: ${user.email}.`,
    });

    await writeActivity({
      req,
      user: session.user,
      action: 'user_created',
      category: 'users',
      targetType: 'User',
      targetId: String(user._id),
      targetLabel: user.name || user.email,
      details: `Created ${role} account for ${user.email}.`,
      metadata: { role, status: user.status },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: 'User created successfully',
      mailSent: Boolean(mailResult?.ok),
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to create user' },
      { status: 500 }
    );
  }
}

export async function PATCH(req) {
  try {
    const session = await auth();
    if (!ensureAdmin(session)) {
      return NextResponse.json(
        { success: false, message: 'Admin access required' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const userId = String(body?.userId || '').trim();
    const status = String(body?.status || '')
      .trim()
      .toLowerCase();

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return NextResponse.json(
        { success: false, message: 'A valid user is required' },
        { status: 400 }
      );
    }

    const isSelf = String(session.user.id) === userId;
    if (isSelf && body?.status !== undefined) {
      return NextResponse.json(
        {
          success: false,
          message: 'You cannot change your own account status',
        },
        { status: 400 }
      );
    }

    await connect();

    const existing = await User.findById(userId).select(
      'name firstName lastName email role status'
    );
    if (!existing) {
      return NextResponse.json(
        { success: false, message: 'User not found' },
        { status: 404 }
      );
    }
    if (!ensureSuperadmin(session) && existing.role === 'superadmin') {
      return NextResponse.json(
        { success: false, message: 'Only a superadmin can update another superadmin.' },
        { status: 403 }
      );
    }

    const updates = {};
    if (body?.status !== undefined) {
      if (!['active', 'suspended'].includes(status)) {
        return NextResponse.json(
          { success: false, message: 'Choose active or suspended status.' },
          { status: 400 }
        );
      }
      updates.status = status === 'suspended' ? 'Suspended' : 'Active';
    }

    const firstName =
      body?.firstName === undefined
        ? existing.firstName
        : String(body.firstName || '').trim();
    const lastName =
      body?.lastName === undefined
        ? existing.lastName
        : String(body.lastName || '').trim();
    const email =
      body?.email === undefined
        ? String(existing.email || '').trim().toLowerCase()
        : String(body.email || '').trim().toLowerCase();
    const phone =
      body?.phone === undefined
        ? String(existing.phone || '')
        : String(body.phone || '').trim();
    const hasProfileUpdate = ['firstName', 'lastName', 'email', 'phone'].some(
      (field) => body?.[field] !== undefined
    );
    if (hasProfileUpdate) {
      if (!firstName || !lastName) {
        return NextResponse.json(
          { success: false, message: 'First and last name are required.' },
          { status: 400 }
        );
      }
      const emailRequired = !['branch_admin', 'branch_observer'].includes(
        existing.role
      );
      if (
        (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
        (emailRequired && !email)
      ) {
        return NextResponse.json(
          { success: false, message: 'Enter a valid email address.' },
          { status: 400 }
        );
      }
      updates.firstName = firstName;
      updates.lastName = lastName;
      updates.name = `${firstName} ${lastName}`.trim();
      if (body?.email !== undefined && email) {
        const duplicateEmail = await User.findOne({
          _id: { $ne: userId },
          $expr: { $eq: [{ $toLower: '$email' }, email] },
        }).select('_id');
        if (duplicateEmail) {
          return NextResponse.json(
            { success: false, message: 'A user already exists with this email.' },
            { status: 409 }
          );
        }
        updates.email = email;
      }
      if (body?.phone !== undefined) {
        updates.phone = phone;
        updates.notificationPhone = phone;
      }
    }
    if (!Object.keys(updates).length) {
      return NextResponse.json(
        { success: false, message: 'Provide user details or a status to update.' },
        { status: 400 }
      );
    }

    let user;
    try {
      user = await User.findByIdAndUpdate(
        userId,
        { $set: updates },
        { new: true, runValidators: true }
      )
        .select('name firstName lastName email username phone role status registrationDate createdAt')
        .lean();
    } catch (updateError) {
      if (updateError?.code === 11000) {
        return NextResponse.json(
          { success: false, message: 'A user already exists with this email.' },
          { status: 409 }
        );
      }
      throw updateError;
    }

    if (!user) {
      return NextResponse.json(
        { success: false, message: 'User not found' },
        { status: 404 }
      );
    }

    await writeActivity({
      req,
      user: session.user,
      action:
        body?.status === undefined
          ? 'user_updated'
          : status === 'suspended'
            ? 'user_suspended'
            : 'user_activated',
      category: 'users',
      targetType: 'User',
      targetId: String(user._id),
      targetLabel: user.name || user.email,
      details:
        body?.status === undefined
          ? 'Updated user profile.'
          : `Changed account status to ${status}.`,
      metadata:
        body?.status === undefined ? { role: user.role } : { status },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message:
        body?.status === undefined
          ? 'User updated successfully'
          : `User ${status === 'suspended' ? 'suspended' : 'restored'} successfully`,
      user,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error.message || 'Unable to update user status',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }
    if (!ensureSuperadmin(session)) {
      return NextResponse.json(
        { success: false, message: 'Superadmin access required' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const userId = String(body?.userId || '').trim();
    const otp = String(body?.otp || '').trim();

    if (!mongoose.Types.ObjectId.isValid(userId) || !/^\d{6}$/.test(otp)) {
      return NextResponse.json(
        { success: false, message: 'A valid user and six-digit OTP are required.' },
        { status: 400 }
      );
    }

    if (String(session.user.id) === userId) {
      return NextResponse.json(
        { success: false, message: 'You cannot delete your own account' },
        { status: 400 }
      );
    }

    await connect();
    const email = String(session.user.email || '').trim().toLowerCase();
    const otpRecord = await UserDeleteOtp.findOne({
      userId,
      email,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    });
    if (!otpRecord || otpRecord.attempts >= 5) {
      return NextResponse.json(
        { success: false, message: 'Invalid, expired, or locked OTP. Request a new code.' },
        { status: 400 }
      );
    }
    if (otpRecord.codeHash !== createHash('sha256').update(otp).digest('hex')) {
      const attemptedOtp = await UserDeleteOtp.findOneAndUpdate(
        { _id: otpRecord._id, usedAt: null, attempts: { $lt: 5 } },
        { $inc: { attempts: 1 } },
        { new: true }
      );
      const attempts = attemptedOtp?.attempts ?? 5;
      if (attemptedOtp && attempts >= 5) {
        await UserDeleteOtp.updateOne(
          { _id: attemptedOtp._id, usedAt: null },
          { $set: { usedAt: new Date() } }
        );
      }
      return NextResponse.json(
        {
          success: false,
          message:
            attempts >= 5
              ? 'Too many incorrect OTP attempts. Request a new code.'
              : 'Invalid or expired OTP.',
        },
        { status: 400 }
      );
    }

    const claimedOtp = await UserDeleteOtp.findOneAndUpdate(
      {
        _id: otpRecord._id,
        usedAt: null,
        expiresAt: { $gt: new Date() },
        attempts: { $lt: 5 },
      },
      { $set: { usedAt: new Date() } },
      { new: true }
    );
    if (!claimedOtp) {
      return NextResponse.json(
        { success: false, message: 'This OTP has expired or has already been used.' },
        { status: 400 }
      );
    }

    const deletedUser = await User.findOneAndDelete({
      _id: userId,
    })
      .select('email')
      .lean();

    if (!deletedUser) {
      return NextResponse.json(
        { success: false, message: 'Managed user not found' },
        { status: 404 }
      );
    }

    await writeActivity({
      req,
      user: session.user,
      action: 'user_deleted',
      category: 'users',
      targetType: 'User',
      targetId: userId,
      targetLabel: deletedUser.email,
      details: `Deleted managed user ${deletedUser.email}.`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: 'User deleted successfully',
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to delete user' },
      { status: 500 }
    );
  }
}

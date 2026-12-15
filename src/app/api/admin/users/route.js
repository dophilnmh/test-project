import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import connect from '@/app/utils/db';
import User from '@/app/models/User';
import ElectionOrganizerKyc from '@/app/models/ElectionOrganizerKyc';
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
      'election_superadmin',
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
    if (ensureSuperadmin(session)) {
      const electionOrganizerIds = users
        .filter((user) => user.role === 'election_superadmin')
        .map((user) => user._id);
      const kycRecords = electionOrganizerIds.length
        ? await ElectionOrganizerKyc.find({
            userId: { $in: electionOrganizerIds },
          })
            .select('userId status')
            .lean()
        : [];
      const kycByUserId = new Map(
        kycRecords.map((record) => [String(record.userId), record.status])
      );
      for (const user of users) {
        if (user.role === 'election_superadmin') {
          user.kycStatus = kycByUserId.get(String(user._id)) || 'not_submitted';
        }
      }
    }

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

    let auditLogWarning = '';
    try {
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
      });
    } catch (auditError) {
      console.error('Unable to write the user creation audit entry:', auditError);
      auditLogWarning =
        'The account was created, but its detailed audit entry could not be saved.';
    }

    return NextResponse.json({
      success: true,
      message: 'User created successfully',
      mailSent: Boolean(mailResult?.ok),
      auditLogWarning,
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

    let auditLogWarning = '';
    try {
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
      });
    } catch (auditError) {
      console.error('Unable to write the user update audit entry:', auditError);
      auditLogWarning =
        'The user was updated, but its detailed audit entry could not be saved.';
    }

    return NextResponse.json({
      success: true,
      message:
        body?.status === undefined
          ? 'User updated successfully'
          : `User ${status === 'suspended' ? 'suspended' : 'restored'} successfully`,
      auditLogWarning,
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
    const userIds = Array.isArray(body?.userIds)
      ? body.userIds.map((id) => String(id || '').trim())
      : [String(body?.userId || '').trim()];
    const otp = String(body?.otp || '').trim();

    if (
      !userIds.length ||
      userIds.length > 50 ||
      new Set(userIds).size !== userIds.length ||
      userIds.some((id) => !mongoose.Types.ObjectId.isValid(id)) ||
      !/^\d{6}$/.test(otp)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Select between 1 and 50 valid users and provide a six-digit OTP.',
        },
        { status: 400 }
      );
    }

    if (userIds.includes(String(session.user.id))) {
      return NextResponse.json(
        { success: false, message: 'You cannot delete your own account' },
        { status: 400 }
      );
    }

    await connect();
    const email = String(session.user.email || '').trim().toLowerCase();
    const usersToDelete = await User.find({ _id: { $in: userIds } })
      .select('name firstName lastName email')
      .lean();
    if (usersToDelete.length !== userIds.length) {
      return NextResponse.json(
        { success: false, message: 'One or more selected users were not found.' },
        { status: 404 }
      );
    }

    const now = new Date();
    const otpRecords = await UserDeleteOtp.find({
      userId: { $in: userIds },
      email,
      usedAt: null,
      expiresAt: { $gt: now },
      attempts: { $lt: 5 },
    }).lean();
    if (
      otpRecords.length !== userIds.length ||
      otpRecords.some((record) => record.codeHash !== otpRecords[0]?.codeHash)
    ) {
      return NextResponse.json(
        { success: false, message: 'Invalid, expired, or locked OTP. Request a new code.' },
        { status: 400 }
      );
    }
    if (otpRecords[0].codeHash !== createHash('sha256').update(otp).digest('hex')) {
      const attemptResult = await UserDeleteOtp.updateMany(
        {
          userId: { $in: userIds },
          email,
          usedAt: null,
          expiresAt: { $gt: now },
          attempts: { $lt: 5 },
        },
        { $inc: { attempts: 1 } },
      );
      await UserDeleteOtp.updateMany(
        {
          userId: { $in: userIds },
          email,
          usedAt: null,
          attempts: { $gte: 5 },
        },
        { $set: { usedAt: now } }
      );
      const attemptsRemaining = Math.max(
        0,
        5 - Math.min(...otpRecords.map((record) => record.attempts + 1))
      );
      return NextResponse.json(
        {
          success: false,
          message:
            attemptResult.modifiedCount > 0 && attemptsRemaining === 0
              ? 'Too many incorrect OTP attempts. Request a new code.'
              : 'Invalid or expired OTP.',
        },
        { status: 400 }
      );
    }

    const claimedOtp = await UserDeleteOtp.updateMany(
      {
        userId: { $in: userIds },
        email,
        usedAt: null,
        expiresAt: { $gt: now },
        attempts: { $lt: 5 },
        codeHash: otpRecords[0].codeHash,
      },
      { $set: { usedAt: now } }
    );
    if (claimedOtp.modifiedCount !== userIds.length) {
      return NextResponse.json(
        { success: false, message: 'This OTP has expired or has already been used. Request a new code.' },
        { status: 400 }
      );
    }

    await ElectionOrganizerKyc.deleteMany({
      userId: { $in: userIds },
    });
    const deletedUsers = await User.deleteMany({ _id: { $in: userIds } });
    if (!deletedUsers.deletedCount) {
      return NextResponse.json(
        { success: false, message: 'Managed user not found' },
        { status: 404 }
      );
    }

    const activityLogResults = await Promise.allSettled(
      usersToDelete.map((user) =>
        writeActivity({
          req,
          user: session.user,
          action: 'user_deleted',
          category: 'users',
          targetType: 'User',
          targetId: String(user._id),
          targetLabel: user.email || user.name,
          details: `Deleted managed user ${user.email || user.name}.`,
        })
      )
    );
    const activityLogFailures = activityLogResults.filter(
      (result) => result.status === 'rejected'
    ).length;

    return NextResponse.json({
      success: true,
      message: `${deletedUsers.deletedCount} user account${deletedUsers.deletedCount === 1 ? '' : 's'} deleted successfully.`,
      auditLogWarning:
        activityLogFailures > 0
          ? `Deletion succeeded, but activity logging failed for ${activityLogFailures} account${activityLogFailures === 1 ? '' : 's'}.`
          : '',
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to delete user' },
      { status: 500 }
    );
  }
}

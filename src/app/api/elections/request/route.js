import { createHash, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionPackage from '@/app/models/ElectionPackage';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { sendMailSafe } from '@/lib/mailer';
import {
  duplicatePostsMessage,
  findDuplicatePostNames,
  normalizeEmail,
} from '@/lib/elections';
import {
  normalizeElectionCategory,
  priceElectionPackage,
} from '@/lib/electionPackages';

const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

function phoneMatchPattern(value) {
  const digits = String(value || '').replace(/\D/g, '');
  const variants = new Set([digits]);
  if (digits.startsWith('0') && digits.length === 10) {
    variants.add(`254${digits.slice(1)}`);
  } else if (digits.startsWith('254') && digits.length === 12) {
    variants.add(`0${digits.slice(3)}`);
  }
  return [...variants]
    .map((variant) => `^\\D*${variant.split('').join('\\D*')}\\D*$`)
    .join('|');
}

export async function POST(req) {
  try {
    const body = await req.json();
    const electionName = String(body?.electionName || '').trim();
    const cooperativeName = String(body?.cooperativeName || '').trim();
    const organizerName = String(body?.organizerName || '').trim();
    const organizerEmail = normalizeEmail(body?.organizerEmail);
    const organizerPhone = String(body?.organizerPhone || '').trim();
    const organizerOrganization = String(
      body?.organizerOrganization || cooperativeName
    ).trim();
    const electionCategory = normalizeElectionCategory(body?.electionCategory);
    const electionStartAt = new Date(body?.electionStartAt);
    const electionEndAt = new Date(body?.electionEndAt);
    const candidateCount = Number(body?.expectedCandidateCount);
    const voterCount = Number(body?.expectedVoterCount);
    const expectedPostCount = Number(body?.expectedPostCount);
    const packageId = String(body?.packageId || '');
    const branches = Array.isArray(body?.branches)
      ? [...new Set(body.branches.map((value) => String(value || '').trim()).filter(Boolean))]
      : [];
    const postNames = Array.isArray(body?.posts)
      ? body.posts.map((value) => String(value || '').trim()).filter(Boolean)
      : [];
    const duplicatePostNames = findDuplicatePostNames(postNames);
    const fieldErrors = {};

    if (electionName.length < 2 || electionName.length > 120) {
      fieldErrors.electionName = 'Enter an election name between 2 and 120 characters.';
    }
    if (cooperativeName.length < 2) {
      fieldErrors.cooperativeName = 'Enter an organization name with at least 2 characters.';
    }
    if (organizerName.length < 2) {
      fieldErrors.organizerName = 'Enter an organizer name with at least 2 characters.';
    }
    if (!isEmail(organizerEmail)) {
      fieldErrors.organizerEmail = 'Enter a valid organizer email address.';
    }
    if (
      organizerPhone.replace(/\D/g, '').length < 7 ||
      organizerPhone.length > 32
    ) {
      fieldErrors.organizerPhone =
        'Enter a phone number with 7 to 32 characters and at least 7 digits.';
    }
    if (!electionCategory) {
      fieldErrors.electionCategory = 'Select a valid election category.';
    }
    if (Number.isNaN(electionStartAt.getTime())) {
      fieldErrors.electionStartAt = 'Enter a valid election start date and time.';
    } else if (electionStartAt.getTime() < Date.now()) {
      fieldErrors.electionStartAt = 'The election start date and time must be in the future.';
    }
    if (Number.isNaN(electionEndAt.getTime())) {
      fieldErrors.electionEndAt = 'Enter a valid election end date and time.';
    } else if (
      !Number.isNaN(electionStartAt.getTime()) &&
      electionEndAt <= electionStartAt
    ) {
      fieldErrors.electionEndAt = 'The end date and time must be after the start.';
    }
    if (!Number.isInteger(candidateCount) || candidateCount < 1) {
      fieldErrors.expectedCandidateCount = 'Enter a whole number of at least 1.';
    }
    if (!Number.isInteger(voterCount) || voterCount < 1) {
      fieldErrors.expectedVoterCount = 'Enter a whole number of at least 1.';
    }
    if (!postNames.length) {
      fieldErrors.posts = 'Add at least one voting post.';
    }
    if (
      !Number.isInteger(expectedPostCount) ||
      expectedPostCount < 1 ||
      expectedPostCount > 100
    ) {
      fieldErrors.expectedPostCount = 'Choose a whole number of posts from 1 to 100.';
    } else if (postNames.length !== expectedPostCount) {
      fieldErrors.posts = `Enter a name for each post (${postNames.length} of ${expectedPostCount} entered).`;
    }
    if (duplicatePostNames.length) {
      fieldErrors.posts = duplicatePostsMessage(duplicatePostNames);
    }
    if (branches.length > 100) {
      fieldErrors.branches = 'Enter no more than 100 branches.';
    }
    if (postNames.length > 100) {
      fieldErrors.posts = 'Enter no more than 100 voting posts.';
    }
    if (!mongoose.Types.ObjectId.isValid(packageId)) {
      fieldErrors.packageId = 'Select a hosting package.';
    }

    if (Object.keys(fieldErrors).length) {
      return NextResponse.json(
        {
          success: false,
          message: 'Please correct the highlighted fields.',
          fieldErrors,
        },
        { status: 400 }
      );
    }

    await connect();
    const requestMarker = {
      requestAccessTokenHash: { $exists: true, $ne: '' },
    };
    const [existingEmailRequest, existingPhoneRequest] = await Promise.all([
      Election.exists({
        ...requestMarker,
        createdByEmail: organizerEmail,
      }),
      Election.exists({
        ...requestMarker,
        organizerPhone: { $regex: phoneMatchPattern(organizerPhone) },
      }),
    ]);
    const duplicateContactErrors = {};
    if (existingEmailRequest) {
      duplicateContactErrors.organizerEmail =
        'This email has already been used for an election request.';
    }
    if (existingPhoneRequest) {
      duplicateContactErrors.organizerPhone =
        'This phone number has already been used for an election request.';
    }
    if (Object.keys(duplicateContactErrors).length) {
      return NextResponse.json(
        {
          success: false,
          message: 'Use contact details that have not been used for another request.',
          fieldErrors: duplicateContactErrors,
        },
        { status: 409 }
      );
    }

    const electionPackage = await ElectionPackage.findOne({
      _id: packageId,
      isActive: true,
    }).lean();
    if (!electionPackage) {
      return NextResponse.json(
        {
          success: false,
          message: 'This hosting package is no longer available.',
          fieldErrors: { packageId: 'Choose an available hosting package.' },
        },
        { status: 409 }
      );
    }
    if (
      electionPackage.category !== 'all' &&
      electionPackage.category !== electionCategory
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Choose a package configured for this election category.',
          fieldErrors: { packageId: 'This package is not available for the selected category.' },
        },
        { status: 400 }
      );
    }
    if (
      candidateCount > electionPackage.candidateLimit ||
      voterCount > electionPackage.voterLimit
    ) {
      return NextResponse.json(
        {
          success: false,
          message: `This package supports up to ${electionPackage.candidateLimit} candidates and ${electionPackage.voterLimit} voters.`,
          fieldErrors: {
            ...(candidateCount > electionPackage.candidateLimit
              ? { expectedCandidateCount: `This package supports up to ${electionPackage.candidateLimit} candidates.` }
              : {}),
            ...(voterCount > electionPackage.voterLimit
              ? { expectedVoterCount: `This package supports up to ${electionPackage.voterLimit} voters.` }
              : {}),
          },
        },
        { status: 400 }
      );
    }

    const amount = priceElectionPackage(
      electionPackage,
      candidateCount,
      voterCount
    );
    const requestAccessToken = randomBytes(32).toString('base64url');
    const requestAccessTokenHash = createHash('sha256')
      .update(requestAccessToken)
      .digest('hex');
    const election = await Election.create({
      electionName,
      cooperativeName,
      electionDate: electionStartAt,
      electionStartAt,
      electionEndAt,
      electionSuperAdminEmail: organizerEmail,
      electionSuperAdminId: null,
      createdByEmail: organizerEmail,
      organizerName,
      organizerPhone,
      organizerOrganization,
      electionCategory,
      expectedCandidateCount: candidateCount,
      expectedVoterCount: voterCount,
      packageSnapshot: {
        packageId: electionPackage._id,
        name: electionPackage.name,
        category: electionPackage.category,
        candidateLimit: electionPackage.candidateLimit,
        voterLimit: electionPackage.voterLimit,
        basePrice: electionPackage.basePrice,
        candidateUnitPrice: electionPackage.candidateUnitPrice,
        voterUnitPrice: electionPackage.voterUnitPrice,
        amount,
        currency: electionPackage.currency || 'KES',
      },
      paymentStatus: 'pending',
      lifecycleStatus: 'pending_approval',
      requestAccessTokenHash,
      branches,
      posts: postNames.map((name) => ({ name, candidates: [] })),
      voters: [],
      status: 'pending_approval',
      votingStatus: 'closed',
    });

    await ElectionAuditLog.create({
      electionId: election._id,
      actorEmail: organizerEmail,
      actorRole: 'public',
      action: 'election_request_created',
      details: 'A public election hosting request was submitted for approval.',
      metadata: {
        packageId: String(electionPackage._id),
        packageName: electionPackage.name,
        amount,
        candidateCount,
        voterCount,
      },
    });

    const statusUrl = new URL(
      '/elections/request/status',
      process.env.NEXTAUTH_URL || new URL(req.url).origin
    );
    statusUrl.searchParams.set('id', String(election._id));
    statusUrl.searchParams.set('token', requestAccessToken);
    const emailDelivery = await sendMailSafe({
      to: organizerEmail,
      subject: `Election request received: ${electionName}`,
      text: [
        `Your election request has been received and is pending System Owner review.`,
        `Election: ${electionName}`,
        `Starts: ${electionStartAt.toLocaleString()}`,
        `Ends: ${electionEndAt.toLocaleString()}`,
        `Package: ${electionPackage.name}`,
        `Hosting price: KES ${amount.toLocaleString()}`,
        `Request reference: ${election._id}`,
        `Save this private status token: ${requestAccessToken}`,
        `You can check status at ${statusUrl.toString()}.`,
      ].join('\n'),
    });

    return NextResponse.json(
      {
        success: true,
        message: emailDelivery.ok
          ? 'Election request submitted. Check your email for the private status token.'
          : 'Election request submitted, but the confirmation email could not be delivered. Save the private status token below.',
        request: {
          id: String(election._id),
          reference: String(election._id),
          accessToken: requestAccessToken,
          status: election.lifecycleStatus,
          packageName: election.packageSnapshot.name,
          amount,
          currency: 'KES',
          emailSent: emailDelivery.ok,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to submit election request.' },
      { status: 500 }
    );
  }
}

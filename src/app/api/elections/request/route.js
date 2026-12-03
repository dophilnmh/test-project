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
    const packageId = String(body?.packageId || '');
    const branches = Array.isArray(body?.branches)
      ? [...new Set(body.branches.map((value) => String(value || '').trim()).filter(Boolean))]
      : [];
    const postNames = Array.isArray(body?.posts)
      ? body.posts.map((value) => String(value || '').trim()).filter(Boolean)
      : [];
    const duplicatePostNames = findDuplicatePostNames(postNames);

    if (
      electionName.length < 2 ||
      electionName.length > 120 ||
      cooperativeName.length < 2 ||
      organizerName.length < 2 ||
      !isEmail(organizerEmail) ||
      organizerPhone.replace(/\D/g, '').length < 7 ||
      !electionCategory ||
      Number.isNaN(electionStartAt.getTime()) ||
      Number.isNaN(electionEndAt.getTime()) ||
      electionStartAt.getTime() < Date.now() ||
      electionEndAt <= electionStartAt ||
      !Number.isInteger(candidateCount) ||
      candidateCount < 1 ||
      !Number.isInteger(voterCount) ||
      voterCount < 1 ||
      !branches.length ||
      !postNames.length ||
      !mongoose.Types.ObjectId.isValid(packageId)
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Complete the election, organizer, category, start/end date and time, candidate/voter estimates, branches, posts, and package fields with valid values.',
        },
        { status: 400 }
      );
    }
    if (duplicatePostNames.length) {
      return NextResponse.json(
        {
          success: false,
          message: duplicatePostsMessage(duplicatePostNames),
        },
        { status: 400 }
      );
    }
    if (branches.length > 100 || postNames.length > 100) {
      return NextResponse.json(
        { success: false, message: 'A request can include up to 100 branches and posts.' },
        { status: 400 }
      );
    }

    await connect();
    const electionPackage = await ElectionPackage.findOne({
      _id: packageId,
      isActive: true,
    }).lean();
    if (!electionPackage) {
      return NextResponse.json(
        { success: false, message: 'This hosting package is no longer available.' },
        { status: 409 }
      );
    }
    if (
      electionPackage.category !== 'all' &&
      electionPackage.category !== electionCategory
    ) {
      return NextResponse.json(
        { success: false, message: 'Choose a package configured for this election category.' },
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

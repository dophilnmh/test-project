import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import { auth } from '@/app/auth';
import {
  canReviewCandidateApplication,
  canManageElection,
  duplicatePostsMessage,
  findDuplicatePostNames,
  normalizeEmail,
} from '@/lib/elections';
import {
  electionRegistrationClosedMessage,
  getElectionVotingWindow,
  isCandidateRegistrationClosed,
  syncElectionSchedule,
} from '@/lib/electionSchedule';

function isCloudinaryImage(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && url.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

export async function GET(_, { params }) {
  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      'electionName branches posts status packageSnapshot electionDate electionStartAt electionEndAt votingStatus lifecycleStatus openedAt closedAt'
    );
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    await syncElectionSchedule(election);
    if (isCandidateRegistrationClosed(election)) {
      return NextResponse.json(
        { success: false, message: electionRegistrationClosedMessage(election) },
        { status: 409 }
      );
    }
    if (
      election.packageSnapshot?.packageId &&
      !['approved', 'activated'].includes(election.status)
    ) {
      return NextResponse.json(
        { success: false, message: 'Candidate registration opens after the election request is approved.' },
        { status: 409 }
      );
    }

    const duplicatePostNames = findDuplicatePostNames(election.posts);
    if (duplicatePostNames.length) {
      return NextResponse.json(
        { success: false, message: duplicatePostsMessage(duplicatePostNames) },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      election: {
        _id: String(election._id),
        electionName: election.electionName,
        branches: election.branches || [],
        posts: (election.posts || []).map((post) => ({
          _id: String(post._id),
          name: post.name,
        })),
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to load candidate registration.' },
      { status: 500 }
    );
  }
}

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id.' },
        { status: 400 }
      );
    }

    const body = await req.json();
    const fullName = String(body?.fullName || '').trim();
    const fullNameLower = fullName.replace(/\s+/g, ' ').toLowerCase();
    const branchInput = String(body?.branch || '').trim();
    const postId = String(body?.postId || '').trim();
    const photoUrl = String(body?.photoUrl || '').trim();
    const logoUrl = String(body?.logoUrl || '').trim();
    const slogan = String(body?.slogan || '').trim();
    if (
      fullName.length < 2 ||
      fullName.length > 120 ||
      slogan.length > 240 ||
      !branchInput ||
      !mongoose.Types.ObjectId.isValid(postId) ||
      !isCloudinaryImage(photoUrl) ||
      !isCloudinaryImage(logoUrl)
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Enter a valid full name and branch, select an election post, and upload both images.',
        },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id).select(
      'branches posts status packageSnapshot electionDate electionStartAt electionEndAt votingStatus lifecycleStatus openedAt closedAt'
    );
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    const now = new Date();
    await syncElectionSchedule(election, now);
    if (isCandidateRegistrationClosed(election, now)) {
      return NextResponse.json(
        { success: false, message: electionRegistrationClosedMessage(election, now) },
        { status: 409 }
      );
    }
    if (
      election.packageSnapshot?.packageId &&
      !['approved', 'activated'].includes(election.status)
    ) {
      return NextResponse.json(
        { success: false, message: 'Candidate registration opens after the election request is approved.' },
        { status: 409 }
      );
    }
    const duplicatePostNames = findDuplicatePostNames(election.posts);
    if (duplicatePostNames.length) {
      return NextResponse.json(
        { success: false, message: duplicatePostsMessage(duplicatePostNames) },
        { status: 409 }
      );
    }

    const branch = (election.branches || []).find(
      (item) => String(item).trim().toLowerCase() === branchInput.toLowerCase()
    );
    const post = (election.posts || []).find(
      (item) => String(item._id) === postId
    );
    if (!branch || !post) {
      return NextResponse.json(
        {
          success: false,
          message: 'Select a branch and post configured for this election.',
        },
        { status: 400 }
      );
    }

    const duplicate = await Election.exists({
      _id: id,
      candidateApplications: {
        $elemMatch: { fullNameLower },
      },
    });
    if (duplicate) {
      return NextResponse.json(
        {
          success: false,
          message: 'An application with this name already exists for this election.',
        },
        { status: 409 }
      );
    }

    const { startAt } = getElectionVotingWindow(election);
    const updatedElection = await Election.findOneAndUpdate(
      {
        _id: id,
        votingStatus: { $ne: 'open' },
        openedAt: null,
        closedAt: null,
        lifecycleStatus: { $ne: 'completed' },
        $expr: {
          $gt: [
            { $ifNull: ['$electionStartAt', '$electionDate'] },
            '$$NOW',
          ],
        },
        posts: { $elemMatch: { _id: post._id } },
        candidateApplications: {
          $not: { $elemMatch: { fullNameLower } },
        },
      },
      {
        $push: {
          candidateApplications: {
            fullName,
            fullNameLower,
            photoUrl,
            logoUrl,
            slogan,
            branch,
            postId: post._id,
            postName: post.name,
            status: 'pending',
          },
        },
      },
      { new: true, projection: { candidateApplications: { $slice: -1 } } }
    ).lean();
    if (!updatedElection) {
      const currentElection = await Election.findById(id).select(
        'electionDate electionStartAt electionEndAt votingStatus lifecycleStatus openedAt closedAt'
      ).lean();
      if (
        isCandidateRegistrationClosed(currentElection) ||
        (startAt && new Date() >= startAt)
      ) {
        return NextResponse.json(
          { success: false, message: electionRegistrationClosedMessage(currentElection) },
          { status: 409 }
        );
      }
      return NextResponse.json(
        {
          success: false,
          message: 'This application was already submitted or the election changed. Refresh and try again.',
        },
        { status: 409 }
      );
    }

    const application = updatedElection.candidateApplications?.[0];
    return NextResponse.json(
      {
        success: true,
        message: 'Candidate application submitted successfully.',
        applicationId: String(application?._id || ''),
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to submit candidate application.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req, { params }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid election id.' },
        { status: 400 }
      );
    }
    const body = await req.json();
    const applicationId = String(body?.applicationId || '');
    const status = String(body?.status || '');
    if (
      !mongoose.Types.ObjectId.isValid(applicationId) ||
      !['approved', 'rejected'].includes(status)
    ) {
      return NextResponse.json(
        { success: false, message: 'Choose a valid candidate application and decision.' },
        { status: 400 }
      );
    }

    await connect();
    const election = await Election.findById(id);
    if (!election) {
      return NextResponse.json(
        { success: false, message: 'Election not found.' },
        { status: 404 }
      );
    }
    const branchScopedAccess = Boolean(
      session.user.role === 'branch_admin' &&
      String(session.user.electionId || '') === String(election._id) &&
      String(session.user.branchName || '').trim()
    );
    if (!canManageElection(session.user, election) && !branchScopedAccess) {
      return NextResponse.json(
        { success: false, message: 'You cannot manage candidate applications.' },
        { status: 403 }
      );
    }
    if (
      election.packageSnapshot?.packageId &&
      !['approved', 'activated'].includes(election.status)
    ) {
      return NextResponse.json(
        { success: false, message: 'Candidate applications can only be managed after approval.' },
        { status: 409 }
      );
    }
    if (
      election.votingStatus !== 'closed' ||
      (await ElectionVote.exists({ electionId: election._id }))
    ) {
      return NextResponse.json(
        { success: false, message: 'Candidates cannot be changed after voting activity.' },
        { status: 409 }
      );
    }

    const application = election.candidateApplications.id(applicationId);
    if (!application || application.status !== 'pending') {
      return NextResponse.json(
        { success: false, message: 'This candidate application is no longer pending.' },
        { status: 409 }
      );
    }
    if (!canReviewCandidateApplication(session.user, election, application)) {
      return NextResponse.json(
        { success: false, message: 'You can only manage candidate applications from your branch.' },
        { status: 403 }
      );
    }
    const post = election.posts.id(application.postId);
    if (!post) {
      return NextResponse.json(
        { success: false, message: 'The application post is no longer configured.' },
        { status: 409 }
      );
    }

    if (
      status === 'approved' &&
      post.candidates.some(
        (candidate) =>
          candidate.name.trim().toLowerCase() ===
          application.fullName.trim().toLowerCase()
      )
    ) {
      return NextResponse.json(
        { success: false, message: 'This candidate is already listed for the post.' },
        { status: 409 }
      );
    }
    if (
      status === 'approved' &&
      election.packageSnapshot?.candidateLimit > 0 &&
      election.posts.reduce(
        (count, item) => count + (item.candidates?.length || 0),
        0
      ) >= election.packageSnapshot.candidateLimit
    ) {
      return NextResponse.json(
        {
          success: false,
          message: `This package allows at most ${election.packageSnapshot.candidateLimit} candidates.`,
        },
        { status: 409 }
      );
    }

    const applicationFilter = {
      _id: application._id,
      status: 'pending',
      postId: application.postId,
      branch: application.branch,
    };
    const update =
      status === 'approved'
        ? {
            $set: { 'candidateApplications.$[application].status': status },
            $push: {
              'posts.$[post].candidates': {
                name: application.fullName,
                photoUrl: application.photoUrl,
                logoUrl: application.logoUrl,
                slogan: application.slogan || '',
                branch: application.branch,
              },
            },
          }
        : { $set: { 'candidateApplications.$[application].status': status } };
    const updated = await Election.updateOne(
      {
        _id: election._id,
        votingStatus: 'closed',
        candidateApplications: { $elemMatch: applicationFilter },
        ...(status === 'approved' && election.packageSnapshot?.candidateLimit > 0
          ? {
              $expr: {
                $lt: [
                  {
                    $sum: {
                      $map: {
                        input: { $ifNull: ['$posts', []] },
                        as: 'post',
                        in: {
                          $size: { $ifNull: ['$$post.candidates', []] },
                        },
                      },
                    },
                  },
                  election.packageSnapshot.candidateLimit,
                ],
              },
            }
          : {}),
        ...(status === 'approved'
          ? {
              posts: {
                $elemMatch: {
                  _id: application.postId,
                  'candidates.name': {
                    $not: new RegExp(
                      `^${application.fullName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
                      'i'
                    ),
                  },
                },
              },
            }
          : {}),
      },
      update,
      {
        arrayFilters:
          status === 'approved'
            ? [
              {
                'application._id': application._id,
                'application.status': 'pending',
                'application.branch': application.branch,
              },
                { 'post._id': application.postId },
              ]
            : [
              {
                'application._id': application._id,
                'application.status': 'pending',
                'application.branch': application.branch,
              },
            ],
    });
    if (!updated.modifiedCount) {
      return NextResponse.json(
        { success: false, message: 'The application changed; refresh and try again.' },
        { status: 409 }
      );
    }

    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: `candidate_application_${status}`,
      details: `A candidate application was ${status}.`,
      metadata: {
        applicationId: String(application._id),
        postId: String(application.postId),
      },
    });

    return NextResponse.json({
      success: true,
      message: `Candidate application ${status}.`,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to update candidate application.' },
      { status: 500 }
    );
  }
}

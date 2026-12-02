import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionVote from '@/app/models/ElectionVote';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  canManageElection,
  duplicatePostsMessage,
  findDuplicatePostNames,
  normalizeEmail,
} from '@/lib/elections';

function normalizePosts(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100) {
    return { error: 'Add between 1 and 100 election posts.' };
  }
  const posts = [];
  for (const post of value) {
    const name = String(post?.name || '').trim();
    const candidateNames = Array.isArray(post?.candidates)
      ? [
          ...new Set(
            post.candidates
              .map((candidate) =>
                String(
                  typeof candidate === 'string'
                    ? candidate
                    : candidate?.name || ''
                ).trim()
              )
              .filter(Boolean)
          ),
        ]
      : [];
    if (!name || candidateNames.length < 2 || candidateNames.length > 500) {
      return {
        error: 'Each post needs a name and at least two unique candidates.',
      };
    }
    posts.push({
      name,
      candidates: candidateNames.map((candidateName) => ({
        name: candidateName,
      })),
    });
  }
  const duplicatePostNames = findDuplicatePostNames(posts);
  if (duplicatePostNames.length) {
    return { error: duplicatePostsMessage(duplicatePostNames) };
  }
  return { posts };
}

export async function PATCH(req, { params }) {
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
    const normalized = normalizePosts(body?.posts);
    if (normalized.error) {
      return NextResponse.json(
        { success: false, message: normalized.error },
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
        { success: false, message: 'You cannot edit election posts.' },
        { status: 403 }
      );
    }
    if (
      !['draft', 'rejected', 'approved'].includes(election.status) ||
      election.votingStatus !== 'closed' ||
      election.openedAt ||
      (await ElectionVote.exists({ electionId: election._id }))
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Election posts are locked after the setup is submitted for approval.',
        },
        { status: 409 }
      );
    }
    const candidateCount = normalized.posts.reduce(
      (count, post) => count + post.candidates.length,
      0
    );
    if (
      election.packageSnapshot?.candidateLimit > 0 &&
      candidateCount > election.packageSnapshot.candidateLimit
    ) {
      return NextResponse.json(
        {
          success: false,
          message: `This package allows at most ${election.packageSnapshot.candidateLimit} candidates.`,
        },
        { status: 400 }
      );
    }

    const updatedPosts = normalized.posts.map((post) => {
      const currentPost = election.posts.find(
        (item) => item.name.trim().toLowerCase() === post.name.toLowerCase()
      );
      const currentCandidates = new Map(
        (currentPost?.candidates || []).map((candidate) => [
          candidate.name.trim().toLowerCase(),
          candidate,
        ])
      );
      return {
        ...(currentPost ? { _id: currentPost._id } : {}),
        name: post.name,
        candidates: post.candidates.map((candidate) => {
          const currentCandidate = currentCandidates.get(
            candidate.name.trim().toLowerCase()
          );
          return currentCandidate ? currentCandidate.toObject() : candidate;
        }),
      };
    });
    const updatedPostIds = new Set(updatedPosts.map((post) => String(post._id)));
    if (
      election.candidateApplications.some(
        (application) => !updatedPostIds.has(String(application.postId))
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Keep or resolve every post with a candidate application before changing the post list.',
        },
        { status: 409 }
      );
    }
    election.posts = updatedPosts;
    await election.save();
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'posts_updated',
      details: `Election posts were updated (${normalized.posts.length} posts).`,
      metadata: { postCount: normalized.posts.length },
    });

    return NextResponse.json({
      success: true,
      message: 'Election posts and candidates updated.',
      posts: election.posts,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to update posts' },
      { status: 500 }
    );
  }
}

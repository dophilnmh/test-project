import { createHash, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  duplicatePostsMessage,
  findDuplicatePostNames,
  isPlatformOwner,
  normalizeEmail,
} from '@/lib/elections';

export async function POST(_, { params }) {
  let approvedElectionId = '';
  let activationCodeHash = '';
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required' },
        { status: 401 }
      );
    }
    if (!isPlatformOwner(session.user)) {
      return NextResponse.json(
        { success: false, message: 'Platform Owner approval is required.' },
        { status: 403 }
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
    const pendingElection = await Election.findOne({
      _id: id,
      status: 'pending_approval',
    })
      .select('posts')
      .lean();
    if (!pendingElection) {
      return NextResponse.json(
        {
          success: false,
          message: 'Election not found or it is no longer pending approval.',
        },
        { status: 409 }
      );
    }
    const duplicatePostNames = findDuplicatePostNames(pendingElection.posts);
    if (duplicatePostNames.length) {
      return NextResponse.json(
        { success: false, message: duplicatePostsMessage(duplicatePostNames) },
        { status: 409 }
      );
    }

    const activationCode = randomBytes(24).toString('hex').toUpperCase();
    activationCodeHash = createHash('sha256')
      .update(activationCode)
      .digest('hex');
    const election = await Election.findOneAndUpdate(
      { _id: id, status: 'pending_approval' },
      {
        $set: {
          status: 'approved',
          approvedAt: new Date(),
          approvedByEmail: normalizeEmail(session.user.email),
          activationCodeHash,
        },
      },
      { new: true }
    ).lean();

    if (!election) {
      return NextResponse.json(
        {
          success: false,
          message: 'Election not found or it is no longer pending approval.',
        },
        { status: 409 }
      );
    }
    approvedElectionId = String(election._id);
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: normalizeEmail(session.user.email),
      actorRole: String(session.user.role || ''),
      action: 'election_approved',
      details: 'Platform Owner approved the election and generated a one-time activation code.',
    });

    return NextResponse.json({
      success: true,
      message:
        'Election approved. Share this one-time activation code securely with its Election Super Admin.',
      activationCode,
      election,
    });
  } catch (error) {
    if (approvedElectionId && activationCodeHash) {
      try {
        await Election.updateOne(
          {
            _id: approvedElectionId,
            status: 'approved',
            activationCodeHash,
          },
          {
            $set: { status: 'pending_approval', approvedAt: null, approvedByEmail: '' },
            $unset: { activationCodeHash: '' },
          }
        );
      } catch (cleanupError) {
        console.error('Unable to roll back election approval:', cleanupError);
      }
    }
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to approve election' },
      { status: 500 }
    );
  }
}

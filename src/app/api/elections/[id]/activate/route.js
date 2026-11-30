import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import {
  duplicatePostsMessage,
  findDuplicatePostNames,
  isElectionSuperAdmin,
  normalizeEmail,
} from '@/lib/elections';

export async function POST(req, { params }) {
  let activatedElectionId = '';
  let activationCodeHash = '';
  let activatedAt = null;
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
    const activationCode = String(body?.activationCode || '')
      .trim()
      .toUpperCase();
    if (!/^[A-F0-9]{48}$/.test(activationCode)) {
      return NextResponse.json(
        { success: false, message: 'Enter a valid activation code.' },
        { status: 400 }
      );
    }

    activationCodeHash = createHash('sha256')
      .update(activationCode)
      .digest('hex');

    await connect();
    const assignedElection = await Election.findById(id).lean();
    if (
      !assignedElection ||
      !isElectionSuperAdmin(session.user, assignedElection)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Only the assigned Election Super Admin can activate this election.',
        },
        { status: 403 }
      );
    }
    const duplicatePostNames = findDuplicatePostNames(assignedElection.posts);
    if (duplicatePostNames.length) {
      return NextResponse.json(
        { success: false, message: duplicatePostsMessage(duplicatePostNames) },
        { status: 409 }
      );
    }
    activatedAt = new Date();
    const election = await Election.findOneAndUpdate(
      {
        _id: id,
        status: 'approved',
        $or: [
          { electionSuperAdminId: session.user.id },
          {
            electionSuperAdminId: null,
            electionSuperAdminEmail: normalizeEmail(session.user.email),
          },
        ],
        activationCodeHash,
      },
      {
        $set: { status: 'activated', activatedAt },
        $unset: { activationCodeHash: '' },
      },
      { new: true }
    ).lean();

    if (!election) {
      return NextResponse.json(
        {
          success: false,
          message:
            'The code is invalid, already used, or does not belong to an election assigned to your account.',
        },
        { status: 400 }
      );
    }
    activatedElectionId = String(election._id);
    await ElectionAuditLog.create({
      electionId: election._id,
      actorId: String(session.user.id || ''),
      actorEmail: String(session.user.email || ''),
      actorRole: String(session.user.role || ''),
      action: 'election_activated',
      details: 'Election activation code was redeemed by the assigned Election Super Admin.',
    });

    return NextResponse.json({
      success: true,
      message: 'Election activated successfully.',
      election,
    });
  } catch (error) {
    if (activatedElectionId && activationCodeHash && activatedAt) {
      try {
        const rollback = await Election.updateOne(
          {
            _id: activatedElectionId,
            status: 'activated',
            activatedAt,
            votingStatus: 'closed',
            openedAt: null,
          },
          {
            $set: { status: 'approved', activationCodeHash },
            $unset: { activatedAt: '' },
          }
        );
        if (!rollback.modifiedCount) {
          console.error(
            'Unable to roll back activation because election state changed after code redemption.'
          );
        }
      } catch (cleanupError) {
        console.error('Unable to roll back election activation:', cleanupError);
      }
    }
    return NextResponse.json(
      { success: false, message: error.message || 'Unable to activate election' },
      { status: 500 }
    );
  }
}

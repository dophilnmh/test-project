import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { auth } from '@/app/auth';
import connect from '@/app/utils/db';
import Election from '@/app/models/Election';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import Organizer from '@/app/models/Organizer';
import User from '@/app/models/User';
import { getSMSBalance, hasSMSCredits } from '@/lib/smsBalance';
import {
  getVoterDeliveryValidation,
  getVoterRegisterFingerprint,
} from '@/lib/electionVoterRegister';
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
    const assignedElection = await Election.findById(id)
      .select('+voters.votingCodeHash +voterRegisterFingerprint')
      .lean();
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
    const voterRegisterFingerprint = getVoterRegisterFingerprint(
      assignedElection.voters
    );
    if (
      !assignedElection.voters?.length ||
      assignedElection.voterRegisterStatus !== 'approved' ||
      assignedElection.voterRegisterFingerprint !== voterRegisterFingerprint
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'The voter register is awaiting review. A platform Super Admin must open Admin > Elections > Election workspace, select Review voter register, compare the entries with the institution’s official roster, and approve it before activation.',
        },
        { status: 409 }
      );
    }
    let assignedOrganizerUser = assignedElection.electionSuperAdminId
      ? await User.findById(assignedElection.electionSuperAdminId)
          .select('_id role electionOrganizerVerificationStatus')
          .lean()
      : await User.findOne({
          role: 'election_superadmin',
          $expr: {
            $eq: [
              { $toLower: '$email' },
              normalizeEmail(assignedElection.electionSuperAdminEmail),
            ],
          },
        })
          .select('_id role electionOrganizerVerificationStatus')
          .lean();
    if (assignedOrganizerUser?.role !== 'election_superadmin') {
      assignedOrganizerUser = null;
    }
    let organizerVerificationStatus =
      assignedOrganizerUser?.electionOrganizerVerificationStatus;
    if (!assignedOrganizerUser) {
      let assignedEventOrganizer = assignedElection.electionSuperAdminId
        ? await Organizer.findById(assignedElection.electionSuperAdminId)
            .select('_id electionOrganizerVerificationStatus')
            .lean()
        : null;
      if (!assignedEventOrganizer) {
        assignedEventOrganizer = await Organizer.findOne({
          $expr: {
            $eq: [
              { $toLower: '$email' },
              normalizeEmail(assignedElection.electionSuperAdminEmail),
            ],
          },
        })
          .select('_id electionOrganizerVerificationStatus')
          .lean();
      }
      organizerVerificationStatus =
        assignedEventOrganizer?.electionOrganizerVerificationStatus;
    }
    if (organizerVerificationStatus !== 'verified') {
      return NextResponse.json(
        {
          success: false,
          message:
            'Election organiser verification is pending. Ask a platform Super Admin to review the account under Admin > Users before activating this election.',
        },
        { status: 409 }
      );
    }
    const duplicatePostNames = findDuplicatePostNames(assignedElection.posts);
    if (duplicatePostNames.length) {
      return NextResponse.json(
        { success: false, message: duplicatePostsMessage(duplicatePostNames) },
        { status: 409 }
      );
    }
    if (
      assignedElection.packageSnapshot?.packageId &&
      (
        !assignedElection.posts.length ||
        assignedElection.posts.some(
          (post) => !Array.isArray(post.candidates) || post.candidates.length < 2
        ) ||
        assignedElection.voters.some((voter) => !voter.votingCodeHash)
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Add at least two candidates to every post and import a complete voter register before activation.',
        },
        { status: 409 }
      );
    }
    const deliveryValidation = getVoterDeliveryValidation(
      assignedElection.voters,
      assignedElection.physicalVotingEnabled
    );
    if (
      assignedElection.voters.some((voter) => !voter.votingCodeHash) ||
      deliveryValidation.invalidVoterContact
    ) {
      return NextResponse.json(
        {
          success: false,
          message: assignedElection.physicalVotingEnabled
            ? 'Every voter needs a class; provide both a valid email and phone for online voting, or leave both blank for booth-only voting.'
            : 'Every voter needs a valid email address and phone number for online voting.',
        },
        { status: 409 }
      );
    }

    if (deliveryValidation.requiresSmsCredits) {
      let smsBalance;
      try {
        smsBalance = await getSMSBalance();
      } catch (error) {
        return NextResponse.json(
          {
            success: false,
            message: `SMS balance must be verified before activation. ${error.message}`,
          },
          { status: 503 }
        );
      }
      if (!hasSMSCredits(smsBalance)) {
        return NextResponse.json(
          {
            success: false,
            message:
              'This election cannot be activated because the SMS balance is zero. Top up SMS credits to deliver voter codes, then try again.',
          },
          { status: 409 }
        );
      }
    }

    activatedAt = new Date();
    const election = await Election.findOneAndUpdate(
      {
        _id: id,
        status: 'approved',
        activationCodeExpiresAt: { $gt: new Date() },
        voterRegisterStatus: 'approved',
        voterRegisterFingerprint,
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
        $set: {
          status: 'activated',
          lifecycleStatus: 'active',
          activatedAt,
          activationCodeUsedAt: activatedAt,
        },
        $unset: {
          activationCodeHash: '',
          activationCodeExpiresAt: '',
        },
      },
      { new: true }
    ).lean();

    if (!election) {
      return NextResponse.json(
        {
          success: false,
          message:
            'The code is invalid, expired, already used, or does not belong to an election assigned to your account.',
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

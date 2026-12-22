import { fingerprintElectionSecret } from './electionSecurity.js';
import {
  isValidVoterPhone,
  normalizeVoterName,
} from './electionVoterSession.js';
import { electionRegistrationClosedMessage, isCandidateRegistrationClosed } from './electionSchedule.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function saveVoterRegisterBeforeStart(election) {
  election.$where = {
    status: { $in: ['draft', 'rejected', 'approved'] },
    votingStatus: 'closed',
    openedAt: null,
    closedAt: null,
    lifecycleStatus: { $ne: 'completed' },
    $expr: {
      $gt: [{ $ifNull: ['$electionStartAt', '$electionDate'] }, '$$NOW'],
    },
  };
  try {
    await election.save();
  } catch (error) {
    if (error.name === 'DocumentNotFoundError') {
      const current = await election.constructor.findById(election._id);
      if (current && isCandidateRegistrationClosed(current)) {
        const closed = new Error(electionRegistrationClosedMessage(current));
        closed.code = 'ELECTION_REGISTRATION_CLOSED';
        throw closed;
      }
    }
    throw error;
  }
}

export function getVoterRegisterFingerprint(voters) {
  const rows = (Array.isArray(voters) ? voters : [])
    .map((voter) => ({
      membershipId: String(voter.membershipId || '').trim().toLowerCase(),
      name: normalizeVoterName(voter.name),
      branch: String(voter.branch || '').trim().toLowerCase(),
      className: String(voter.className || '').trim().toLowerCase(),
      identityNumber: String(voter.identityNumber || '').trim().toLowerCase(),
    }))
    .sort((left, right) => left.membershipId.localeCompare(right.membershipId));
  return fingerprintElectionSecret(JSON.stringify(rows));
}

export function markVoterRegisterPendingReview(election) {
  election.voterRegisterFingerprint = getVoterRegisterFingerprint(election.voters);
  election.voterRegisterStatus = election.voters.length
    ? 'pending_review'
    : 'not_submitted';
  election.voterRegisterReviewedAt = null;
  election.voterRegisterReviewedBy = '';
  election.voterRegisterReviewNote = '';
}

export function getVoterDeliveryValidation(voters, physicalVotingEnabled) {
  const voterList = Array.isArray(voters) ? voters : [];
  const invalidVoterContact = voterList.some((voter) => {
    const hasEmail = Boolean(String(voter.email || '').trim());
    const hasPhone = Boolean(String(voter.phone || '').trim());
    if (physicalVotingEnabled) {
      return (
        !String(voter.className || '').trim() ||
        hasEmail !== hasPhone ||
        (hasEmail &&
          (!EMAIL_PATTERN.test(voter.email) || !isValidVoterPhone(voter.phone)))
      );
    }
    return (
      !EMAIL_PATTERN.test(voter.email) || !isValidVoterPhone(voter.phone)
    );
  });
  return {
    invalidVoterContact,
    requiresSmsCredits: voterList.some((voter) =>
      isValidVoterPhone(voter.phone)
    ),
  };
}

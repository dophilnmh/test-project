import { fingerprintElectionSecret } from './electionSecurity.js';
import {
  isValidVoterPhone,
  normalizeVoterName,
} from './electionVoterSession.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

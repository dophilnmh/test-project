import { createHash, randomBytes } from 'node:crypto';
import { normalizeEmail } from './elections.js';

export const VOTER_SESSION_MAX_AGE_SECONDS = 2 * 60 * 60;
export const BOOTH_ACCESS_CODE_MAX_AGE_MS = 5 * 60 * 1000;
export const BOOTH_SESSION_MAX_AGE_SECONDS = 20 * 60;

export function normalizeVoterName(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeVoterPhone(value) {
  return String(value || '').replace(/\D/g, '');
}

export function isValidVoterPhone(value) {
  const phone = normalizeVoterPhone(value);
  return phone.length >= 7 && phone.length <= 15;
}

export function voterIdentityMatches(voter, { email, fullName, phone }) {
  return Boolean(
    normalizeVoterName(voter?.name) &&
      normalizeEmail(voter?.email) &&
      normalizeVoterPhone(voter?.phone) &&
      normalizeVoterName(voter.name) === normalizeVoterName(fullName) &&
      normalizeEmail(voter.email) === normalizeEmail(email) &&
      normalizeVoterPhone(voter.phone) === normalizeVoterPhone(phone)
  );
}

export function createVoterSession(
  maxAgeSeconds = VOTER_SESSION_MAX_AGE_SECONDS
) {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    hash: hashVoterSessionToken(token),
    expiresAt: new Date(Date.now() + maxAgeSeconds * 1000),
  };
}

export function hashVoterSessionToken(token) {
  return createHash('sha256').update(String(token || '')).digest('hex');
}

export function voterSessionCookieName(electionId) {
  return `election-voter-${String(electionId)}`;
}

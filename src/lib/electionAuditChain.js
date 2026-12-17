import { createHash } from 'node:crypto';

export const GENESIS_AUDIT_HASH = '0'.repeat(64);

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value.toHexString === 'function') {
    return value.toHexString();
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stableValue(value[key])])
    );
  }
  if (value instanceof Date) return value.toISOString();
  return value;
}

export function calculateAuditEntryHash(entry) {
  const hashPayload = {
    electionId: String(entry.electionId),
    sequence: entry.chainSequence,
    previousHash: entry.previousHash,
    createdAt: new Date(entry.createdAt).toISOString(),
    actorId: String(entry.actorId || ''),
    actorEmail: String(entry.actorEmail || ''),
    actorRole: String(entry.actorRole || ''),
    action: String(entry.action || '').trim(),
    details: String(entry.details || '').trim(),
    metadata: entry.metadata || {},
    ipAddress: entry.ipAddress || '',
    userAgent: String(entry.userAgent || '').slice(0, 500),
    browserId: String(entry.browserId || 'Not available').slice(0, 64),
    sessionIdHash: String(
      entry.sessionIdHash || 'Not available'
    ).slice(0, 64),
    location: String(
      entry.location || 'Location not known'
    ).slice(0, 160),
  };
  return createHash('sha256')
    .update(JSON.stringify(stableValue(hashPayload)))
    .digest('hex');
}

export function verifyElectionAuditChain(entries, chainHead) {
  const chainedEntries = entries
    .filter((entry) => Number.isInteger(entry.chainSequence))
    .sort((left, right) => left.chainSequence - right.chainSequence);
  let expectedPreviousHash = GENESIS_AUDIT_HASH;
  let isValid = true;

  for (let index = 0; index < chainedEntries.length; index += 1) {
    const entry = chainedEntries[index];
    if (
      entry.chainSequence !== index + 1 ||
      entry.previousHash !== expectedPreviousHash ||
      entry.entryHash !== calculateAuditEntryHash(entry)
    ) {
      isValid = false;
      break;
    }
    expectedPreviousHash = entry.entryHash;
  }

  if (
    (chainHead?.sequence || 0) !==
      (chainedEntries.at(-1)?.chainSequence || 0) ||
    (chainHead?.latestHash || GENESIS_AUDIT_HASH) !==
      (chainedEntries.at(-1)?.entryHash || GENESIS_AUDIT_HASH)
  ) {
    isValid = false;
  }

  return {
    status: !chainedEntries.length
      ? chainHead?.sequence
        ? 'failed'
        : 'not_started'
      : !isValid
        ? 'failed'
        : entries.length !== chainedEntries.length
          ? 'partial'
          : 'verified',
    chainedEntries: chainedEntries.length,
    legacyEntries: entries.length - chainedEntries.length,
  };
}

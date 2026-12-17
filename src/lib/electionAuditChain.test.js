import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateAuditEntryHash,
  GENESIS_AUDIT_HASH,
  verifyElectionAuditChain,
} from './electionAuditChain.js';

describe('election audit entry hashes', () => {
  const entry = {
    electionId: 'election-1',
    chainSequence: 1,
    previousHash: '0'.repeat(64),
    createdAt: '2025-01-01T10:00:00.000Z',
    actorId: 'admin-1',
    actorEmail: 'admin@example.com',
    actorRole: 'superadmin',
    action: 'election_approved',
    details: 'Election approved.',
    metadata: { reason: 'Reviewed', fields: { end: '2025-01-03' } },
    ipAddress: 'Not available',
    userAgent: 'Browser',
    browserId: 'Not available',
    sessionIdHash: 'Not available',
    location: 'Location not known',
  };
  const hashedEntry = {
    ...entry,
    entryHash: calculateAuditEntryHash(entry),
  };
  const chainHead = {
    sequence: 1,
    latestHash: hashedEntry.entryHash,
  };

  it('hashes metadata consistently regardless of object key order', () => {
    const reordered = {
      ...entry,
      metadata: {
        fields: { end: '2025-01-03' },
        reason: 'Reviewed',
      },
    };
    assert.equal(calculateAuditEntryHash(entry), calculateAuditEntryHash(reordered));
  });

  it('detects changes to audited content', () => {
    assert.notEqual(
      calculateAuditEntryHash(entry),
      calculateAuditEntryHash({ ...entry, details: 'Edited after the fact.' })
    );
  });

  it('verifies a complete chain and flags a missing tail entry', () => {
    assert.equal(
      verifyElectionAuditChain([hashedEntry], chainHead).status,
      'verified'
    );
    assert.equal(
      verifyElectionAuditChain([], chainHead).status,
      'failed'
    );
  });

  it('labels legacy entries as partial and never verifies their integrity', () => {
    const legacy = { ...entry, chainSequence: undefined };
    const result = verifyElectionAuditChain(
      [legacy, hashedEntry],
      chainHead
    );
    assert.equal(result.status, 'partial');
    assert.equal(result.legacyEntries, 1);
    assert.equal(
      verifyElectionAuditChain([legacy], null).status,
      'not_started'
    );
    assert.equal(GENESIS_AUDIT_HASH.length, 64);
  });
});

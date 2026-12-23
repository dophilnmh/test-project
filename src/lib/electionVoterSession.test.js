import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createVoterSession,
  boothIdentityMatches,
  BOOTH_ACCESS_CODE_MAX_AGE_MS,
  hashVoterSessionToken,
  voterIdentityMatches,
} from './electionVoterSession.js';

describe('voterIdentityMatches', () => {
  const voter = {
    name: 'Ada  Lovelace',
    email: 'ada@example.com',
    phone: '+1 (415) 555-0134',
  };

  it('matches name, email, and phone despite formatting differences', () => {
    assert.equal(
      voterIdentityMatches(voter, {
        fullName: '  ADA Lovelace ',
        email: 'ADA@EXAMPLE.COM ',
        phone: '1-415-555-0134',
      }),
      true
    );
  });

  it('rejects a mismatch in each required identity field', () => {
    for (const details of [
      { fullName: 'Ada Byron', email: voter.email, phone: voter.phone },
      { fullName: voter.name, email: 'wrong@example.com', phone: voter.phone },
      { fullName: voter.name, email: voter.email, phone: '415-555-9999' },
    ]) {
      assert.equal(voterIdentityMatches(voter, details), false);
    }
  });

  it('does not verify a legacy record with missing required identity data', () => {
    assert.equal(
      voterIdentityMatches(
        { name: voter.name, email: '', phone: voter.phone },
        { fullName: voter.name, email: '', phone: voter.phone }
      ),
      false
    );
  });
});

describe('physical booth verification', () => {
  const voter = { membershipId: 'A123', name: 'Ada Lovelace', className: 'Form 1' };
  it('requires matching admission number, name and class', () => {
    const identity = { membershipId: 'a123', fullName: ' ADA  LOVELACE ', className: 'form 1' };
    assert.equal(boothIdentityMatches(voter, identity), true);
    for (const change of [{ membershipId: 'wrong' }, { fullName: 'wrong' }, { className: 'wrong' }, { className: '' }]) {
      assert.equal(boothIdentityMatches(voter, { ...identity, ...change }), false);
    }
  });
  it('allows one hour to use an issued code', () => {
    assert.equal(BOOTH_ACCESS_CODE_MAX_AGE_MS, 60 * 60 * 1000);
  });
});

describe('voter session token', () => {
  it('stores only a token hash and returns the raw token for the cookie', () => {
    const session = createVoterSession();
    assert.notEqual(session.token, session.hash);
    assert.equal(session.hash, hashVoterSessionToken(session.token));
    assert.ok(session.expiresAt.getTime() > Date.now());
  });
});

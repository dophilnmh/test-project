import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createVoterSession,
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

describe('voter session token', () => {
  it('stores only a token hash and returns the raw token for the cookie', () => {
    const session = createVoterSession();
    assert.notEqual(session.token, session.hash);
    assert.equal(session.hash, hashVoterSessionToken(session.token));
    assert.ok(session.expiresAt.getTime() > Date.now());
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getVoterDeliveryValidation,
  getVoterRegisterFingerprint,
  saveVoterRegisterBeforeStart,
} from './electionVoterRegister.js';

describe('registration write guard', () => {
  it('guards the write against the election starting while registration is processed', async () => {
    const election = { save: async () => {} };
    await saveVoterRegisterBeforeStart(election);
    assert.deepEqual(election.$where.$expr.$gt, [
      { $ifNull: ['$electionStartAt', '$electionDate'] },
      '$$NOW',
    ]);
    assert.equal(election.$where.votingStatus, 'closed');
    assert.equal(election.$where.openedAt, null);
  });

  it('reports the requested message when the election starts during the write', async () => {
    const election = {
      _id: 'election',
      constructor: { findById: async () => ({ votingStatus: 'open' }) },
      save: async () => {
        const error = new Error('No matching election');
        error.name = 'DocumentNotFoundError';
        throw error;
      },
    };
    await assert.rejects(saveVoterRegisterBeforeStart(election), {
      code: 'ELECTION_REGISTRATION_CLOSED',
      message: 'Election ongoing, Cant register',
    });
  });
});

describe('election voter-register fingerprint', () => {
  it('is stable for roster ordering and harmless name/identifier casing', () => {
    const previousSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = 'test-secret-for-voter-register';
    try {
      const first = [
        { membershipId: 'ST-002', name: 'Student Two', branch: 'North', className: 'Form 2' },
        { membershipId: 'ST-001', name: 'Student One', branch: 'North', className: 'Form 2' },
      ];
      const reordered = [
        { membershipId: 'st-001', name: ' student   one ', branch: 'north', className: 'form 2' },
        { membershipId: 'st-002', name: 'STUDENT TWO', branch: 'NORTH', className: 'FORM 2' },
      ];

      assert.equal(
        getVoterRegisterFingerprint(first),
        getVoterRegisterFingerprint(reordered)
      );
    } finally {
      if (previousSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = previousSecret;
    }
  });

  it('changes when a voter identity, assigned class, or identity number changes', () => {
    const previousSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = 'test-secret-for-voter-register';
    try {
      const roster = [
        { membershipId: 'ST-001', name: 'Student One', branch: 'North', className: 'Form 2' },
      ];

      assert.notEqual(
        getVoterRegisterFingerprint(roster),
        getVoterRegisterFingerprint([
          { ...roster[0], membershipId: 'ST-009' },
        ])
      );
      assert.notEqual(
        getVoterRegisterFingerprint(roster),
        getVoterRegisterFingerprint([
          { ...roster[0], className: 'Form 3' },
        ])
      );
      assert.notEqual(
        getVoterRegisterFingerprint([
          { ...roster[0], identityNumber: 'ID-001' },
        ]),
        getVoterRegisterFingerprint([
          { ...roster[0], identityNumber: 'ID-002' },
        ])
      );
      assert.notEqual(
        getVoterRegisterFingerprint(roster),
        getVoterRegisterFingerprint([
          { ...roster[0], branch: 'South' },
        ])
      );
      assert.notEqual(
        getVoterRegisterFingerprint(roster),
        getVoterRegisterFingerprint([
          { ...roster[0], name: 'Student Two' },
        ])
      );
    } finally {
      if (previousSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = previousSecret;
    }
  });

  it('allows class-listed booth-only voters without requiring SMS credits', () => {
    assert.deepEqual(
      getVoterDeliveryValidation(
        [{ name: 'Student One', className: 'Form 2', email: '', phone: '' }],
        true
      ),
      { invalidVoterContact: false, requiresSmsCredits: false }
    );
  });

  it('requires complete online contacts outside booth mode and rejects partial details', () => {
    const onlineVoter = {
      name: 'Student One',
      className: 'Form 2',
      email: 'student@example.edu',
      phone: '+254700000000',
    };
    assert.deepEqual(getVoterDeliveryValidation([onlineVoter], true), {
      invalidVoterContact: false,
      requiresSmsCredits: true,
    });
    assert.equal(
      getVoterDeliveryValidation(
        [{ ...onlineVoter, phone: '' }],
        true
      ).invalidVoterContact,
      true
    );
    assert.equal(
      getVoterDeliveryValidation(
        [{ ...onlineVoter, phone: '' }],
        false
      ).invalidVoterContact,
      true
    );
  });
});

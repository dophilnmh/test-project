import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import mongoose from 'mongoose';
import ElectionAuditChain from './ElectionAuditChain.js';
import ElectionAuditLog from './ElectionAuditLog.js';
import { verifyElectionAuditChain } from '../../lib/electionAuditChain.js';

describe('chained election audit creation', () => {
  afterEach(() => mock.restoreAll());

  function mockPersistence() {
    const saved = [];
    const session = {
      async withTransaction(callback) {
        return callback();
      },
      async endSession() {
        this.ended = true;
      },
    };
    mock.method(ElectionAuditChain, 'init', async () => {});
    mock.method(ElectionAuditChain, 'updateOne', async () => ({}));
    mock.method(ElectionAuditChain, 'findOneAndUpdate', async () => ({
      sequence: 1,
      latestHash: '0'.repeat(64),
    }));
    mock.method(mongoose, 'startSession', async () => session);
    mock.method(ElectionAuditLog.prototype, '$save', async function (options) {
      await this.validate();
      saved.push({ document: this, options });
      return this;
    });
    return { saved, session };
  }

  it('creates one guest request audit entry in its transaction', async () => {
    const { saved, session } = mockPersistence();
    const result = await ElectionAuditLog.create({
      electionId: new mongoose.Types.ObjectId(),
      actorRole: 'public',
      action: 'election_request_created',
    });

    assert.ok(result instanceof ElectionAuditLog);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].options.session, session);
    assert.equal(session.ended, true);
    assert.equal(
      verifyElectionAuditChain([result.toObject()], {
        sequence: 1,
        latestHash: result.entryHash,
      }).status,
      'verified'
    );
  });

  it('preserves array results and a caller-provided session', async () => {
    const { saved } = mockPersistence();
    const session = {};
    const result = await ElectionAuditLog.create(
      [{ electionId: new mongoose.Types.ObjectId(), action: 'election_approved' }],
      { session }
    );

    assert.equal(result.length, 1);
    assert.ok(result[0] instanceof ElectionAuditLog);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].options.session, session);
  });
});

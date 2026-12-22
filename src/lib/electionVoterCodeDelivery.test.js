import assert from 'node:assert/strict';
import { it } from 'node:test';
import { deliverApprovedVoterCodes } from './electionVoterCodeDelivery.js';

it('delivers approved codes and reports failures and booth-only voters', async () => {
  const messages = [];
  const result = await deliverApprovedVoterCodes({
    voters: [
      { name: 'One', membershipId: '1', phone: '0700000001', encryptedVotingCode: 'first' },
      { name: 'Two', membershipId: '2', phone: '0700000002', encryptedVotingCode: 'second' },
      { name: 'Three', membershipId: '3', phone: '', encryptedVotingCode: 'third' },
    ],
    electionName: 'Election',
    votingUrl: 'https://example.test/vote',
    decryptCode: (value) => `code-${value}`,
    sendSms: async (message) => {
      messages.push(message);
      return { ok: message.phone === '0700000001' };
    },
  });

  assert.deepEqual(result, { sent: 1, skipped: 1, failed: ['2'] });
  assert.equal(messages.length, 2);
  assert.match(messages[0].message, /code-first/);
});

it('reports missing codes without preventing delivery to other voters', async () => {
  let calls = 0;
  const result = await deliverApprovedVoterCodes({
    voters: [
      { membershipId: '1', phone: '0700000001' },
      { membershipId: '2', phone: '0700000002', encryptedVotingCode: 'code' },
    ],
    electionName: 'Election',
    votingUrl: 'https://example.test/vote',
    decryptCode: (value) => value,
    sendSms: async () => { calls += 1; return { ok: true }; },
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { sent: 1, skipped: 0, failed: ['1'] });
});

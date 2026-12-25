import assert from 'node:assert/strict';
import { it } from 'node:test';
import { auditActorName } from './electionAuditNames.js';

it('uses captured names and only resolves historic authenticated voter access', () => {
  const voters = new Map([['123', 'Voter Name']]);
  const accounts = new Map([['account', 'Account Name']]);
  assert.equal(auditActorName({ metadata: { actorName: 'Captured Name' } }, voters, accounts), 'Captured Name');
  assert.equal(auditActorName({ actorId: 'account' }, voters, accounts), 'Account Name');
  assert.equal(auditActorName({ action: 'voter_ballot_accessed', metadata: { membershipId: '123' } }, voters, accounts), 'Voter Name');
  assert.equal(auditActorName({ action: 'vote_cast', metadata: { membershipId: '123' } }, voters, accounts), '');
  assert.equal(auditActorName({ action: 'voter_login_failed', metadata: { membershipId: '123' } }, voters, accounts), '');
});

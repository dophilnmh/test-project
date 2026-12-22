import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import Election from '../app/models/Election.js';
import { voterProgressArrayFilter, voterProgressConditions } from './electionBallotWrite.js';

const require = createRequire(import.meta.url);
const castArrayFilters = require('mongoose/lib/helpers/update/castArrayFilters');

for (const field of ['votedPosts', 'abstainedPosts', 'skippedPosts']) {
  test(`casts the ${field} array filter without adding voter schema defaults`, () => {
    const now = new Date('2027-01-10T10:00:00Z');
    const conditions = voterProgressConditions(
      [{ _id: 'chair' }, { _id: 'secretary' }],
      1,
      'secretary'
    );
    const filter = voterProgressArrayFilter('member-1', 'session-hash', now, conditions);
    const query = Election.updateOne(
      { voters: { $elemMatch: { membershipId: 'member-1', $and: conditions } } },
      { $addToSet: { [`voters.$[voter].${field}`]: 'secretary' } },
      { arrayFilters: [filter] }
    );

    query.cast(Election);
    castArrayFilters(query);
    assert.deepEqual(query.getFilter().voters.$elemMatch.$and, conditions);
    assert.deepEqual(query.options.arrayFilters, [{
      $and: [
        { 'voter.membershipId': 'member-1' },
        { 'voter.votingSessionHash': 'session-hash' },
        { 'voter.votingSessionExpiresAt': { $gt: now } },
        { 'voter.votedPosts': { $ne: 'secretary' } },
        { 'voter.abstainedPosts': { $ne: 'secretary' } },
        { $or: [{ 'voter.votedPosts': 'chair' }, { 'voter.abstainedPosts': 'chair' }, { 'voter.skippedPosts': 'chair' }] },
      ],
    }]);
  });
}

test('casts completing a skipped post while clearing its temporary skip', () => {
  const now = new Date('2027-01-10T10:00:00Z');
  const conditions = voterProgressConditions([{ _id: 'chair' }], 0, 'chair');
  const filter = voterProgressArrayFilter('member-1', 'session-hash', now, conditions);
  const query = Election.updateOne(
    { voters: { $elemMatch: { membershipId: 'member-1', $and: conditions } } },
    {
      $addToSet: { 'voters.$[voter].votedPosts': 'chair' },
      $pull: { 'voters.$[voter].skippedPosts': 'chair' },
    },
    { arrayFilters: [filter] }
  );
  query.cast(Election);
  castArrayFilters(query);
  assert.equal(query.getUpdate().$pull['voters.$[voter].skippedPosts'], 'chair');
  assert.equal(query.getUpdate().$addToSet['voters.$[voter].votedPosts'], 'chair');
});

import assert from 'node:assert/strict';
import { it } from 'node:test';
import { buildLiveDisplay, liveDisplayScope } from './electionLiveDisplay.js';

it('limits link creation to the assigned roles and branch', () => {
  const election = { _id: 'e1', electionSuperAdminId: 'owner' };
  assert.deepEqual(liveDisplayScope({ role: 'superadmin' }, election), { branch: null });
  assert.deepEqual(liveDisplayScope({ role: 'election_superadmin', id: 'owner' }, election), { branch: null });
  assert.deepEqual(liveDisplayScope({ role: 'branch_admin', electionId: 'e1', branchName: 'North' }, election), { branch: 'North' });
  assert.equal(liveDisplayScope({ role: 'branch_admin', electionId: 'e2', branchName: 'North' }, election), null);
  assert.equal(liveDisplayScope({ role: 'branch_observer', electionId: 'e1', branchName: 'North' }, election), null);
});

it('orders candidates by votes and uses branch-scoped voter turnout', () => {
  const display = buildLiveDisplay({
    electionName: 'Election',
    voters: [
      { branch: 'North', votedPosts: ['p1'] },
      { branch: 'North', votedPosts: [] },
      { branch: 'South', votedPosts: ['p1'] },
    ],
    posts: [{ _id: 'p1', name: 'Chair', candidates: [
      { _id: 'a', name: 'A' }, { _id: 'b', name: 'B' },
    ] }],
  }, [
    { _id: { postId: 'p1', candidateId: 'a' }, votes: 1 },
    { _id: { postId: 'p1', candidateId: 'b' }, votes: 3 },
  ], 'North');
  assert.equal(display.registered, 2);
  assert.equal(display.turnout, 50);
  assert.equal(display.votesCast, 4);
  assert.deepEqual(display.posts[0].candidates.map((candidate) => candidate.name), ['B', 'A']);
});

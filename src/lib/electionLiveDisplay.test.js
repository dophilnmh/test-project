import assert from 'node:assert/strict';
import { it } from 'node:test';
import { buildLiveDisplay, liveDisplayLeaders, liveDisplayScope, liveDisplayStatus } from './electionLiveDisplay.js';

it('identifies winners and ties without declaring a winner when no votes were cast', () => {
  const candidates = [
    { name: 'A', branch: 'North', votes: 4 },
    { name: 'B', branch: 'South', votes: 6 },
    { name: 'C', branch: 'East', votes: 6 },
  ];
  assert.deepEqual(liveDisplayLeaders(candidates), [candidates[1], candidates[2]]);
  assert.deepEqual(liveDisplayLeaders(candidates.slice(0, 2)), [candidates[1]]);
  assert.deepEqual(liveDisplayLeaders([{ name: 'A', votes: 0 }]), []);
});

it('distinguishes upcoming, live, manually stopped and scheduled ended elections', () => {
  const election = {
    electionStartAt: '2027-01-10T09:00:00Z',
    electionEndAt: '2027-01-10T10:00:00Z',
    votingStatus: 'closed',
  };
  assert.equal(liveDisplayStatus(election, new Date('2027-01-10T08:00:00Z')), 'upcoming');
  assert.equal(liveDisplayStatus({ ...election, votingStatus: 'open' }, new Date('2027-01-10T09:30:00Z')), 'live');
  assert.equal(liveDisplayStatus({ ...election, lifecycleStatus: 'completed', closedAt: '2027-01-10T09:30:00Z' }, new Date('2027-01-10T11:00:00Z')), 'stopped');
  assert.equal(liveDisplayStatus({ ...election, lifecycleStatus: 'completed', closedAt: '2027-01-10T10:00:00Z' }, new Date('2027-01-10T10:00:00Z')), 'ended');
});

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
    electionName: 'KISUMU POLY',
    voters: [
      { branch: 'North', votedPosts: ['p1'] },
      { branch: 'North', votedPosts: [] },
      { branch: 'South', votedPosts: ['p1'] },
    ],
    posts: [{ _id: 'p1', name: 'Chair', candidates: [
      { _id: 'a', name: 'A' }, { _id: 'b', name: 'B' }, { _id: 'c', name: 'C' },
    ] }],
  }, [
    { _id: { postId: 'p1', candidateId: 'a' }, votes: 1 },
    { _id: { postId: 'p1', candidateId: 'b' }, votes: 3 },
  ], 'North');
  assert.equal(display.electionName, 'KISUMU POLY');
  assert.equal(display.registered, 2);
  assert.equal(display.turnout, 50);
  assert.equal(display.votesCast, 4);
  assert.deepEqual(display.posts[0].candidates.map(({ name, votes }) => [name, votes]), [['B', 3], ['A', 1], ['C', 0]]);
  assert.equal(display.finalResultsAvailable, false);
});

it('marks manually closed and scheduled-ended results as final, but not a stopped election without closure', () => {
  const election = { electionName: 'Example Election', voters: [], posts: [], votingStatus: 'closed' };
  assert.equal(buildLiveDisplay(election, [], null).finalResultsAvailable, false);
  assert.equal(buildLiveDisplay({ ...election, closedAt: new Date(), lifecycleStatus: 'completed' }, [], null).finalResultsAvailable, true);
  assert.equal(buildLiveDisplay({ ...election, electionEndAt: '2020-01-01T00:00:00Z' }, [], null).finalResultsAvailable, true);
});

it('uses each saved election name exactly and rejects a missing name', () => {
  const election = { voters: [], posts: [], votingStatus: 'closed' };
  for (const electionName of ['Kisumu Polytechnic Elections', 'Branch Officers 2027']) {
    assert.equal(buildLiveDisplay({ ...election, electionName }, [], null).electionName, electionName);
    assert.equal(buildLiveDisplay({ ...election, electionName }, [], 'North').electionName, electionName);
  }
  assert.throws(() => buildLiveDisplay(election, [], null), /saved election name is missing/);
  assert.throws(() => buildLiveDisplay({ ...election, electionName: '  ' }, [], null), /saved election name is missing/);
});

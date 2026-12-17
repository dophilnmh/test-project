import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateElectionResults } from './electionResults.js';

describe('branch-scoped election results', () => {
  it('handles malformed branch data and returns only the observer branch', () => {
    const election = {
      _id: 'election-1',
      electionName: 'Branch election',
      branches: { invalid: true },
      posts: [
        {
          _id: 'post-1',
          name: 'Chairperson',
          candidates: [
            { _id: 'candidate-1', name: 'Amina' },
            { _id: 'candidate-2', name: 'Brian' },
          ],
        },
      ],
      voters: [
        { branch: 'Kisumu', votedPosts: ['post-1'] },
        { branch: 'Nairobi', votedPosts: ['post-1'] },
      ],
    };
    const groupedVotes = [
      {
        _id: {
          branch: 'Kisumu',
          postId: 'post-1',
          candidateId: 'candidate-1',
        },
        votes: 2,
      },
      {
        _id: {
          branch: 'Nairobi',
          postId: 'post-1',
          candidateId: 'candidate-2',
        },
        votes: 3,
      },
    ];

    const results = calculateElectionResults(
      election,
      groupedVotes,
      'Kisumu'
    );

    assert.deepEqual(results.branches.map((branch) => branch.branch), ['Kisumu']);
    assert.equal(results.summary.totalEligible, 1);
    assert.equal(results.posts[0].winner.name, 'Amina');
    assert.deepEqual(
      results.posts[0].candidates.map((candidate) => candidate.votes),
      [2, 0]
    );
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getNextUnansweredPostIndex } from './elections.js';

describe('getNextUnansweredPostIndex', () => {
  const posts = [
    { _id: 'chair' },
    { _id: 'secretary' },
    { _id: 'treasurer' },
    { _id: 'organizer' },
  ];

  it('uses the configured post order and resumes at the first unanswered post', () => {
    assert.equal(
      getNextUnansweredPostIndex(
        posts,
        ['chair', 'secretary'],
        []
      ),
      2
    );
  });

  it('treats skipped posts as completed for sequential progress', () => {
    assert.equal(
      getNextUnansweredPostIndex(posts, ['chair'], ['secretary', 'treasurer']),
      3
    );
  });

  it('returns -1 once all posts are voted or skipped', () => {
    assert.equal(
      getNextUnansweredPostIndex(
        posts,
        ['chair', 'treasurer'],
        ['secretary', 'organizer']
      ),
      -1
    );
  });
});

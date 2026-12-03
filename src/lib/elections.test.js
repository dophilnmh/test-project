import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getNextUnansweredPostIndex,
  normalizeElectionPayload,
} from './elections.js';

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

  describe('normalizeElectionPayload schedule', () => {
    const payload = {
      electionName: 'Annual Election',
      cooperativeName: 'Example Cooperative',
      electionDate: '2027-01-10T09:00:00.000Z',
      electionStartAt: '2027-01-10T09:00:00.000Z',
      electionEndAt: '2027-01-10T17:00:00.000Z',
      electionSuperAdminEmail: 'organizer@example.com',
    };

    it('accepts a schedule with an end later than its start', () => {
      const result = normalizeElectionPayload(payload);

      assert.equal(result.error, undefined);
      assert.equal(result.data.electionStartAt.toISOString(), payload.electionStartAt);
      assert.equal(result.data.electionEndAt.toISOString(), payload.electionEndAt);
    });

    it('rejects a schedule whose end is not after its start', () => {
      const result = normalizeElectionPayload({
        ...payload,
        electionEndAt: payload.electionStartAt,
      });

      assert.equal(
        result.error,
        'Election end date/time must be after its start date/time.'
      );
    });

    it('rejects a schedule missing either endpoint', () => {
      const result = normalizeElectionPayload({
        ...payload,
        electionEndAt: '',
      });

      assert.equal(result.error, 'Enter both the election start and end date/time.');
    });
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

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canApplyElectionEndTimeAdjustment,
  canRequestElectionEndTimeAdjustment,
  isElectionEnded,
} from './electionEndTime.js';

const now = new Date('2026-12-15T10:00:00.000Z');

describe('election end-time lifecycle', () => {
  it('allows requests only while an activated election is currently open', () => {
    const election = {
      status: 'activated',
      votingStatus: 'open',
      electionStartAt: '2026-12-15T09:00:00.000Z',
      electionEndAt: '2026-12-15T11:00:00.000Z',
    };

    assert.equal(canRequestElectionEndTimeAdjustment(election, now), true);
    assert.equal(
      canRequestElectionEndTimeAdjustment(
        { ...election, votingStatus: 'closed' },
        now
      ),
      false
    );
    assert.equal(
      canRequestElectionEndTimeAdjustment(
        { ...election, electionEndAt: '2026-12-15T09:30:00.000Z' },
        now
      ),
      false
    );
  });

  it('recognizes closed elections whose scheduled end has passed', () => {
    assert.equal(
      isElectionEnded(
        {
          status: 'activated',
          votingStatus: 'closed',
          electionEndAt: '2026-12-15T09:00:00.000Z',
        },
        now
      ),
      true
    );
    assert.equal(
      isElectionEnded(
        {
          status: 'activated',
          votingStatus: 'open',
          lifecycleStatus: 'completed',
          electionEndAt: '2026-12-15T09:00:00.000Z',
        },
        now
      ),
      false
    );
  });

  it('lets Super Admin approval resume voting only after the scheduled close', () => {
    const election = {
      status: 'activated',
      votingStatus: 'closed',
      lifecycleStatus: 'completed',
      electionEndAt: '2026-12-15T09:00:00.000Z',
      closedAt: '2026-12-15T09:00:00.000Z',
    };

    assert.equal(
      canApplyElectionEndTimeAdjustment(
        election,
        '2026-12-15T12:00:00.000Z',
        now
      ),
      true
    );
    assert.equal(
      canApplyElectionEndTimeAdjustment(
        { ...election, closedAt: '2026-12-15T08:30:00.000Z' },
        '2026-12-15T12:00:00.000Z',
        now
      ),
      false
    );
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canApplyElectionEndTimeAdjustment,
  canRequestElectionEndTimeAdjustment,
  calculateExtendedEndTime,
  getElectionEndTimeAdjustmentWindow,
  isElectionEnded,
} from './electionEndTime.js';

const now = new Date('2026-12-15T10:00:00.000Z');

describe('election end-time lifecycle', () => {
  it('only adds positive whole minutes or hours to the current end', () => {
    const end = '2026-12-15T11:00:00.000Z';
    assert.equal(calculateExtendedEndTime(end, 30, 'minutes').toISOString(), '2026-12-15T11:30:00.000Z');
    assert.equal(calculateExtendedEndTime(end, 2, 'hours').toISOString(), '2026-12-15T13:00:00.000Z');
    for (const [duration, unit] of [[0, 'minutes'], [-1, 'hours'], [1.5, 'hours'], [1, 'days'], [Number.MAX_SAFE_INTEGER, 'hours']]) {
      assert.equal(calculateExtendedEndTime(end, duration, unit), null);
    }
  });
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

  it('does not allow approval after an election has completed', () => {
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
      false
    );
  });

  it('allows approval only for upcoming or ongoing elections, never closed elections', () => {
    const upcoming = {
      status: 'activated',
      votingStatus: 'closed',
      lifecycleStatus: 'approved',
      electionStartAt: '2026-12-15T11:00:00.000Z',
      electionEndAt: '2026-12-15T13:00:00.000Z',
      closedAt: null,
    };
    const completed = {
      status: 'activated',
      votingStatus: 'closed',
      lifecycleStatus: 'completed',
      electionStartAt: '2026-12-15T08:00:00.000Z',
      electionEndAt: '2026-12-15T09:00:00.000Z',
      closedAt: '2026-12-15T09:00:00.000Z',
    };

    assert.equal(getElectionEndTimeAdjustmentWindow(upcoming, now), 'upcoming');
    assert.equal(
      canApplyElectionEndTimeAdjustment(
        upcoming,
        '2026-12-15T14:00:00.000Z',
        now
      ),
      true
    );
    assert.equal(
      canApplyElectionEndTimeAdjustment(
        completed,
        '2026-12-15T12:00:00.000Z',
        now
      ),
      false
    );
    assert.equal(
      getElectionEndTimeAdjustmentWindow(
        { ...upcoming, closedAt: '2026-12-15T09:30:00.000Z' },
        now
      ),
      null
    );
  });
});

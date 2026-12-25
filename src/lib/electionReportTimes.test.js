import assert from 'node:assert/strict';
import { it } from 'node:test';
import { reportVotingTimes } from './electionReportTimes.js';

it('formats recorded voting times in EAT without substituting scheduled times', () => {
  assert.deepEqual(reportVotingTimes({
    openedAt: '2027-01-09T22:30:00Z',
    closedAt: '2027-01-10T09:45:00Z',
  }), {
    opened: '10/01/2027, 01:30:00 EAT',
    closed: '10/01/2027, 12:45:00 EAT',
  });
  assert.deepEqual(reportVotingTimes({ electionDate: '2027-01-10' }), {
    opened: 'Not recorded',
    closed: 'Not recorded',
  });
});

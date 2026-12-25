import { formatEastAfricaDateTime } from './dateTime.js';

export function reportVotingTimes(election) {
  return {
    opened: election.openedAt ? formatEastAfricaDateTime(election.openedAt) : 'Not recorded',
    closed: election.closedAt ? formatEastAfricaDateTime(election.closedAt) : 'Not recorded',
  };
}

export function isElectionEnded(election, now = new Date()) {
  const endAt = new Date(election?.electionEndAt || NaN);
  return Boolean(
    ['activated', 'completed'].includes(election?.status) &&
      election?.votingStatus === 'closed' &&
      (election?.lifecycleStatus === 'completed' ||
        (!Number.isNaN(endAt.getTime()) && endAt <= now))
  );
}

export function calculateExtendedEndTime(endAt, duration, unit) {
  const end = new Date(endAt || NaN);
  if (
    Number.isNaN(end.getTime()) ||
    !Number.isSafeInteger(duration) ||
    duration < 1 ||
    !['minutes', 'hours'].includes(unit)
  ) return null;
  const milliseconds = duration * (unit === 'hours' ? 60 : 1) * 60_000;
  if (!Number.isSafeInteger(milliseconds)) return null;
  const result = new Date(end.getTime() + milliseconds);
  return Number.isNaN(result.getTime()) || result <= end ? null : result;
}

export function getElectionEndTimeAdjustmentWindow(
  election,
  now = new Date()
) {
  const startAt = new Date(
    election?.electionStartAt || election?.electionDate || NaN
  );
  const endAt = new Date(election?.electionEndAt || NaN);
  if (
    election?.status !== 'activated' ||
    election?.lifecycleStatus === 'completed' ||
    Number.isNaN(startAt.getTime()) ||
    Number.isNaN(endAt.getTime()) ||
    now >= endAt
  ) {
    return null;
  }

  if (now < startAt) {
    return election.votingStatus === 'closed' && !election.closedAt
      ? 'upcoming'
      : null;
  }

  return election.votingStatus === 'open' ? 'ongoing' : null;
}

export function canRequestElectionEndTimeAdjustment(
  election,
  now = new Date()
) {
  return getElectionEndTimeAdjustmentWindow(election, now) === 'ongoing';
}

export function canApplyElectionEndTimeAdjustment(
  election,
  requestedEndAt,
  now = new Date()
) {
  const endAt = new Date(election?.electionEndAt || NaN);
  const proposedEndAt = new Date(requestedEndAt || NaN);
  if (
    Number.isNaN(endAt.getTime()) ||
    Number.isNaN(proposedEndAt.getTime()) ||
    proposedEndAt <= endAt ||
    proposedEndAt <= now ||
    !getElectionEndTimeAdjustmentWindow(election, now)
  ) {
    return false;
  }
  return true;
}

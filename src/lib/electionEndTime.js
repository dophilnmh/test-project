export function isElectionEnded(election, now = new Date()) {
  const endAt = new Date(election?.electionEndAt || NaN);
  return Boolean(
    ['activated', 'completed'].includes(election?.status) &&
      election?.votingStatus === 'closed' &&
      (election?.lifecycleStatus === 'completed' ||
        (!Number.isNaN(endAt.getTime()) && endAt <= now))
  );
}

export function canRequestElectionEndTimeAdjustment(election, now = new Date()) {
  const startAt = new Date(
    election?.electionStartAt || election?.electionDate || NaN
  );
  const endAt = new Date(election?.electionEndAt || NaN);
  return Boolean(
    election?.status === 'activated' &&
      election?.votingStatus === 'open' &&
      !Number.isNaN(startAt.getTime()) &&
      !Number.isNaN(endAt.getTime()) &&
      now >= startAt &&
      now < endAt
  );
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
    election?.status !== 'activated'
  ) {
    return false;
  }
  if (canRequestElectionEndTimeAdjustment(election, now)) return true;

  const closedAt = new Date(election?.closedAt || NaN);
  return Boolean(
    election?.votingStatus === 'closed' &&
      election?.lifecycleStatus === 'completed' &&
      endAt <= now &&
      !Number.isNaN(closedAt.getTime()) &&
      closedAt.getTime() === endAt.getTime()
  );
}

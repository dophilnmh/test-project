export const ELECTION_IN_PROGRESS_MESSAGE =
  'Election ongoing, Cant register';

export function electionRegistrationClosedMessage(election, now = new Date()) {
  return isElectionEnded(election, now)
    ? 'Election ended, cannot register.'
    : ELECTION_IN_PROGRESS_MESSAGE;
}

export function isElectionEnded(election, now = new Date()) {
  const { endAt } = getElectionVotingWindow(election);
  return Boolean(
    election?.lifecycleStatus === 'completed' ||
      election?.closedAt ||
      (endAt && now >= endAt)
  );
}

export function votingUnavailableMessage(election, now = new Date()) {
  return isElectionEnded(election, now)
    ? 'Election ended'
    : 'This election is not open for voting.';
}

export function getElectionVotingWindow(election) {
  const startAt = new Date(
    election?.electionStartAt || election?.electionDate || NaN
  );
  const endAt = election?.electionEndAt
    ? new Date(election.electionEndAt)
    : null;

  return {
    startAt: Number.isNaN(startAt.getTime()) ? null : startAt,
    endAt:
      endAt && !Number.isNaN(endAt.getTime())
        ? endAt
        : null,
  };
}

export function isCandidateRegistrationClosed(election, now = new Date()) {
  const { startAt } = getElectionVotingWindow(election);
  return Boolean(
    election?.votingStatus === 'open' ||
      election?.openedAt ||
      election?.closedAt ||
      election?.lifecycleStatus === 'completed' ||
      (startAt && now >= startAt)
  );
}

export function votingWindowFilter() {
  return {
    $expr: {
      $and: [
        {
          $lte: [
            { $ifNull: ['$electionStartAt', '$electionDate'] },
            '$$NOW',
          ],
        },
        {
          $or: [
            { $eq: [{ $ifNull: ['$electionEndAt', null] }, null] },
            { $gt: ['$electionEndAt', '$$NOW'] },
          ],
        },
      ],
    },
  };
}

async function updateElectionSchedule(election, conditions, changes) {
  const model = election.constructor;
  if (typeof model.findOneAndUpdate === 'function' && election._id) {
    const updated = await model.findOneAndUpdate(
      { _id: election._id, status: 'activated', ...conditions },
      { $set: changes },
      { new: true }
    );
    const current = updated || (await model.findById(election._id));
    if (current) election.set(current.toObject());
    return Boolean(updated);
  }

  Object.assign(election, changes);
  await election.save();
  return true;
}

export async function syncElectionSchedule(election, now = new Date()) {
  if (!election || election.status !== 'activated') return election;

  const { startAt, endAt } = getElectionVotingWindow(election);
  if (!startAt) return election;

  if (endAt && now >= endAt) {
    if (election.votingStatus !== 'closed') {
      await updateElectionSchedule(
        election,
        { votingStatus: 'open' },
        {
          votingStatus: 'closed',
          closedAt: endAt,
          lifecycleStatus: 'completed',
        }
      );
    } else if (election.lifecycleStatus !== 'completed') {
      await updateElectionSchedule(
        election,
        {
          votingStatus: 'closed',
          lifecycleStatus: { $ne: 'completed' },
        },
        { lifecycleStatus: 'completed' }
      );
    }
  } else if (now < startAt) {
    if (
      election.votingStatus !== 'closed' &&
      election.lifecycleStatus !== 'completed'
    ) {
      await updateElectionSchedule(
        election,
        {
          votingStatus: 'open',
          lifecycleStatus: { $ne: 'completed' },
        },
        { votingStatus: 'closed', closedAt: null }
      );
    }
  } else if (
    election.votingStatus === 'closed' &&
    election.lifecycleStatus !== 'completed' &&
    !election.closedAt
  ) {
    await updateElectionSchedule(
      election,
      {
        votingStatus: 'closed',
        lifecycleStatus: { $ne: 'completed' },
        closedAt: null,
      },
      {
        votingStatus: 'open',
        openedAt: election.openedAt || startAt,
        closedAt: null,
        lifecycleStatus: 'active',
      }
    );
  }

  return election;
}

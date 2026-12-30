import { hasSubmittedBallot, isElectionSuperAdmin, isPlatformOwner } from './elections.js';
import { getElectionVotingWindow } from './electionSchedule.js';

export function liveDisplayStatus(election, now = new Date()) {
  const { startAt, endAt } = getElectionVotingWindow(election);
  const closedAt = election.closedAt ? new Date(election.closedAt) : null;
  if (closedAt && !Number.isNaN(closedAt.getTime()) && (!endAt || closedAt < endAt)) return 'stopped';
  if (election.lifecycleStatus === 'completed' || (endAt && now >= endAt)) return 'ended';
  if (election.votingStatus === 'open') return 'live';
  return startAt && now < startAt ? 'upcoming' : 'stopped';
}

export function liveDisplayLeaders(candidates) {
  const highest = Math.max(0, ...candidates.map((candidate) => candidate.votes));
  return highest ? candidates.filter((candidate) => candidate.votes === highest) : [];
}

// Expects candidates sorted by votes. Tied candidates share a rank (1, 1, 3).
export function liveDisplayRanks(candidates) {
  let rank = 0;
  return candidates.map((candidate, index) => {
    if (!index || candidate.votes !== candidates[index - 1].votes) rank = index + 1;
    return rank;
  });
}

export function liveDisplayPercentage(votes, total) {
  return total > 0 ? Number((votes * 100 / total).toFixed(2)) : 0;
}

export function advanceLiveDisplayScroll(position, height, elapsedMs) {
  if (height <= 0) return 0;
  return (position + Math.min(elapsedMs, 50) * 0.025) % height;
}

export function liveDisplayScope(user, election) {
  if (isPlatformOwner(user)) return { branch: null };
  if (
    ['election_superadmin', 'organizer'].includes(user?.role) &&
    isElectionSuperAdmin(user, election)
  ) return { branch: null };
  if (
    user?.role === 'branch_admin' &&
    String(user.electionId || '') === String(election?._id || '') &&
    String(user.branchName || '').trim()
  ) return { branch: String(user.branchName).trim() };
  return null;
}

export function buildLiveDisplay(election, groupedVotes, branch) {
  if (typeof election.electionName !== 'string' || !election.electionName.trim()) {
    throw new Error('The saved election name is missing.');
  }
  const voters = branch
    ? election.voters.filter((voter) => voter.branch === branch)
    : election.voters;
  const voted = voters.filter(hasSubmittedBallot).length;
  const counts = new Map(groupedVotes.map((item) => [
    `${item._id.postId}:${item._id.candidateId}`,
    item.votes,
  ]));
  const posts = election.posts.map((post) => {
    const candidates = post.candidates.map((candidate) => ({
      id: String(candidate._id),
      name: candidate.name,
      branch: candidate.branch || '',
      photoUrl: candidate.photoUrl || '',
      logoUrl: candidate.logoUrl || '',
      votes: counts.get(`${post._id}:${candidate._id}`) || 0,
    })).sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));
    return { id: String(post._id), name: post.name, candidates };
  });
  const status = liveDisplayStatus(election);
  return {
    electionName: election.electionName,
    cooperativeName: election.cooperativeName || '',
    venue: election.venue || '',
    status,
    serverTime: new Date().toISOString(),
    finalResultsAvailable: Boolean(election.closedAt || election.lifecycleStatus === 'completed' || status === 'ended'),
    branch,
    electionEndAt: election.electionEndAt,
    registered: voters.length,
    turnout: voters.length ? Number((voted * 100 / voters.length).toFixed(1)) : 0,
    votesCast: posts.reduce((total, post) => total + post.candidates.reduce((sum, candidate) => sum + candidate.votes, 0), 0),
    posts,
  };
}

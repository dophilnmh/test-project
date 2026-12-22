import { hasSubmittedBallot, isElectionSuperAdmin, isPlatformOwner } from './elections.js';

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
  return {
    electionName: election.electionName,
    branch,
    electionEndAt: election.electionEndAt,
    registered: voters.length,
    turnout: voters.length ? Number((voted * 100 / voters.length).toFixed(1)) : 0,
    votesCast: posts.reduce((total, post) => total + post.candidates.reduce((sum, candidate) => sum + candidate.votes, 0), 0),
    posts,
  };
}

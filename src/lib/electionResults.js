import { hasSubmittedBallot } from './elections.js';

function summarizeVoters(voters) {
  const totalEligible = voters.length;
  const totalVoted = voters.filter(hasSubmittedBallot).length;
  const totalNotVoted = totalEligible - totalVoted;
  return {
    totalEligible,
    totalVoted,
    totalNotVoted,
    turnoutPercentage: totalEligible
      ? Number(((totalVoted / totalEligible) * 100).toFixed(2))
      : 0,
  };
}

function winnerFor(candidates) {
  const highestCount = Math.max(0, ...candidates.map((candidate) => candidate.votes));
  if (!highestCount) {
    return { status: 'no_votes', name: '', tiedCandidates: [] };
  }
  const leaders = candidates.filter(
    (candidate) => candidate.votes === highestCount
  );
  if (leaders.length > 1) {
    return {
      status: 'tie',
      name: 'TIE',
      tiedCandidates: leaders.map((candidate) => candidate.name),
    };
  }
  return {
    status: 'winner',
    name: leaders[0].name,
    tiedCandidates: [],
  };
}

export function calculateElectionResults(election, groupedVotes, branchName) {
  const countsByBranch = new Map();
  const overallCounts = new Map();
  for (const record of groupedVotes) {
    const branch = String(record._id.branch || 'Unassigned');
    const key = `${record._id.postId}:${record._id.candidateId}`;
    const branchCounts = countsByBranch.get(branch) || new Map();
    branchCounts.set(key, (branchCounts.get(key) || 0) + record.votes);
    countsByBranch.set(branch, branchCounts);
    overallCounts.set(key, (overallCounts.get(key) || 0) + record.votes);
  }

  const branchScoped = branchName !== null;
  const allVoters = election.voters || [];
  const configuredBranches = Array.isArray(election.branches)
    ? election.branches
    : [];
  const branchNames = [
    ...new Set([
      ...configuredBranches,
      ...countsByBranch.keys(),
    ]),
  ];
  const visibleBranchNames = branchScoped ? [branchName] : branchNames;
  const scopedVoters = branchScoped
    ? allVoters.filter((voter) => voter.branch === branchName)
    : allVoters;

  const buildPosts = (voters, counts) =>
    election.posts.map((post) => {
      const candidateResults = post.candidates.map((candidate) => ({
        candidateId: String(candidate._id),
        name: candidate.name,
        votes: counts.get(`${post._id}:${candidate._id}`) || 0,
      }));
      const totalVotesCast = candidateResults.reduce(
        (total, candidate) => total + candidate.votes,
        0
      );
      const postId = String(post._id);
      const totalAbstained = voters.filter((voter) =>
        (voter.abstainedPosts || []).map(String).includes(postId)
      ).length;
      const totalDidNotVote = voters.filter((voter) =>
        !(voter.votedPosts || []).map(String).includes(postId) &&
        !(voter.abstainedPosts || []).map(String).includes(postId)
      ).length;
      const totalVoted = totalVotesCast;
      const candidates = candidateResults.map((candidate) => ({
        ...candidate,
        percentage: totalVotesCast
          ? Number(((candidate.votes / totalVotesCast) * 100).toFixed(2))
          : 0,
      }));

      return {
        postId: String(post._id),
        name: post.name,
        totalEligible: voters.length,
        totalVoted,
        totalAbstained,
        totalDidNotVote,
        totalVotesCast,
        candidates,
        winner: winnerFor(candidates),
      };
    });

  const overallPosts = buildPosts(scopedVoters, overallCounts);
  const branches = visibleBranchNames.map((branch) => {
    const voters = branchScoped
      ? scopedVoters
      : allVoters.filter((voter) => voter.branch === branch);
    const branchPosts = buildPosts(
      voters,
      countsByBranch.get(branch) || new Map()
    );
    return {
      branch,
      ...summarizeVoters(voters),
      posts: branchPosts,
    };
  });
  const posts = branchScoped
    ? buildPosts(
        scopedVoters,
        countsByBranch.get(branchName) || new Map()
      )
    : overallPosts;
  const totalVotesCast = posts.reduce(
    (total, post) => total + post.totalVotesCast,
    0
  );
  const totalAbstained = posts.reduce(
    (total, post) => total + post.totalAbstained,
    0
  );

  return {
    electionName: election.electionName,
    cooperativeName: election.cooperativeName,
    electionDate: election.electionDate,
    electionId: String(election._id),
    votingStatus: election.votingStatus,
    summary: {
      totalBranches: visibleBranchNames.length,
      ...summarizeVoters(scopedVoters),
      totalPosts: election.posts.length,
      totalVotesCast,
      totalAbstained,
    },
    posts,
    branches,
  };
}

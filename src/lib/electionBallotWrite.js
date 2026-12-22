export function voterProgressConditions(posts, postIndex, postId) {
  return [
    { votedPosts: { $ne: postId } },
    { abstainedPosts: { $ne: postId } },
    ...posts.slice(0, postIndex).map((post) => ({
      $or: [
        { votedPosts: String(post._id) },
        { abstainedPosts: String(post._id) },
        { skippedPosts: String(post._id) },
      ],
    })),
  ];
}

export function voterProgressArrayFilter(membershipId, sessionHash, now, conditions) {
  const prefix = (condition) => {
    if (condition.$or) return { $or: condition.$or.map(prefix) };
    return Object.fromEntries(
      Object.entries(condition).map(([field, value]) => [`voter.${field}`, value])
    );
  };
  return {
    $and: [
      { 'voter.membershipId': membershipId },
      { 'voter.votingSessionHash': sessionHash },
      { 'voter.votingSessionExpiresAt': { $gt: now } },
      ...conditions.map(prefix),
    ],
  };
}

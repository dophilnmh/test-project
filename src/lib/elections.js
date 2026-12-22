import { parseDateTime } from './dateTime.js';

export const normalizeEmail = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();

export const isPlatformOwner = (user) => user?.role === 'superadmin';

export const isBranchUser = (user) =>
  user?.role === 'branch_admin' || user?.role === 'branch_observer';

export const hasSubmittedBallot = (voter) =>
  Boolean(
    voter?.votedPosts?.length || voter?.abstainedPosts?.length
  );

export function getNextUnansweredPostIndex(posts, votedPostIds, abstainedPostIds, skippedPostIds) {
  const completedPostIds = new Set(
    [...(votedPostIds || []), ...(abstainedPostIds || [])].map(String)
  );
  const skipped = new Set((skippedPostIds || []).map(String));
  const untouched = (posts || []).findIndex(
    (post) => {
      const id = String(post?._id || post?.id || '');
      return !completedPostIds.has(id) && !skipped.has(id);
    }
  );
  return untouched >= 0 ? untouched : (posts || []).findIndex(
    (post) => !completedPostIds.has(String(post?._id || post?.id || ''))
  );
}

export function findDuplicatePostNames(posts) {
  const seen = new Map();
  const duplicates = new Set();
  for (const post of Array.isArray(posts) ? posts : []) {
    const name = String(
      typeof post === 'string' ? post : post?.name || ''
    ).trim();
    const normalizedName = name.toLowerCase();
    if (!normalizedName) continue;
    if (seen.has(normalizedName)) duplicates.add(seen.get(normalizedName));
    else seen.set(normalizedName, name);
  }
  return [...duplicates];
}

export function duplicatePostsMessage(names) {
  const uniqueNames = [...new Set(names || [])];
  if (!uniqueNames.length) return '';
  const joinedNames =
    uniqueNames.length === 1
      ? uniqueNames[0]
      : `${uniqueNames.slice(0, -1).join(', ')} and ${uniqueNames.at(-1)}`;
  const verb = uniqueNames.length === 1 ? 'has' : 'have';
  return `Duplicate posts detected. ${joinedNames} ${verb} been entered more than once. Please remove the duplicates before continuing.`;
}

export const isElectionSuperAdmin = (user, election) => {
  const userId = String(user?.id || '');
  const assignedId = String(election?.electionSuperAdminId || '');
  const userEmail = normalizeEmail(user?.email);
  const assignedEmail = normalizeEmail(election?.electionSuperAdminEmail);
  return Boolean(
    (userId && assignedId && userId === assignedId) ||
      (userEmail && assignedEmail && userEmail === assignedEmail)
  );
};

export const canManageElection = (user, election) =>
  isPlatformOwner(user) || isElectionSuperAdmin(user, election);

export function canReviewCandidateApplication(user, election, application) {
  if (canManageElection(user, election)) return true;
  const branchName = String(user?.branchName || '').trim().toLowerCase();
  return Boolean(
    user?.role === 'branch_admin' &&
      String(user.electionId || '') === String(election?._id || '') &&
      branchName &&
      branchName === String(application?.branch || '').trim().toLowerCase()
  );
}

export function candidateApplicationsForBranch(applications, branchName) {
  const branch = String(branchName || '').trim().toLowerCase();
  if (!branch) return [];
  return (Array.isArray(applications) ? applications : [])
    .filter(
      (application) =>
        String(application?.branch || '').trim().toLowerCase() === branch
    )
    .map((application) => ({
      _id: String(application._id),
      fullName: application.fullName,
      photoUrl: application.photoUrl,
      logoUrl: application.logoUrl,
      slogan: application.slogan || '',
      branch: application.branch,
      postName: application.postName,
      status: application.status,
    }));
}

export const canViewElection = (user, election) => {
  if (isPlatformOwner(user)) return true;
  if (isBranchUser(user)) {
    return String(user.electionId || '') === String(election?._id || '');
  }
  if (isElectionSuperAdmin(user, election)) return true;
  const email = normalizeEmail(user?.email);
  return Boolean(
    email &&
      email === normalizeEmail(election?.createdByEmail)
  );
};

export function normalizeElectionPayload(body, requireComplete = false) {
  const electionName = String(body?.electionName || '').trim();
  const cooperativeName = String(body?.cooperativeName || '').trim();
  const electionDate = parseDateTime(body?.electionDate);
  const electionSuperAdminEmail = normalizeEmail(
    body?.electionSuperAdminEmail
  );
  const hasElectionStartAt = Boolean(body?.electionStartAt);
  const hasElectionEndAt = Boolean(body?.electionEndAt);
  const electionStartAt = hasElectionStartAt
    ? parseDateTime(body.electionStartAt)
    : null;
  const electionEndAt = hasElectionEndAt
    ? parseDateTime(body.electionEndAt)
    : null;

  if (!electionName || !cooperativeName || !body?.electionDate) {
    return { error: 'Election name, cooperative name, and date are required.' };
  }
  if (!electionDate) {
    return { error: 'Enter a valid election date.' };
  }
  if (hasElectionStartAt !== hasElectionEndAt) {
    return { error: 'Enter both the election start and end date/time.' };
  }
  if (
    hasElectionStartAt &&
    (!electionStartAt ||
      !electionEndAt ||
      electionEndAt <= electionStartAt)
  ) {
    return { error: 'Election end date/time must be after its start date/time.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(electionSuperAdminEmail)) {
    return { error: 'Enter a valid Election Super Admin email address.' };
  }

  const branches = Array.isArray(body?.branches)
    ? [...new Set(body.branches.map((value) => String(value || '').trim()).filter(Boolean))]
    : [];
  const posts = Array.isArray(body?.posts)
    ? body.posts.map((post) => ({
        name: String(post?.name || '').trim(),
        candidates: Array.isArray(post?.candidates)
          ? [
              ...new Set(
                post.candidates
                  .map((candidate) =>
                    String(
                      typeof candidate === 'string'
                        ? candidate
                        : candidate?.name || ''
                    ).trim()
                  )
                  .filter(Boolean)
              ),
            ].map((name) => ({ name }))
          : [],
      }))
    : [];
  const duplicatePostNames = findDuplicatePostNames(posts);
  if (duplicatePostNames.length) {
    return { error: duplicatePostsMessage(duplicatePostNames) };
  }
  const voters = Array.isArray(body?.voters)
    ? body.voters.map((voter) => ({
        name: String(voter?.name || '').trim(),
        membershipId: String(voter?.membershipId || '').trim(),
        email: normalizeEmail(voter?.email),
        branch: String(voter?.branch || '').trim(),
      }))
    : [];

  if (branches.length > 100 || posts.length > 100 || voters.length > 10000) {
    return { error: 'The election configuration exceeds the supported size.' };
  }
  if (posts.some((post) => !post.name || post.candidates.length > 500)) {
    return { error: 'Each post must have a name and a valid candidate list.' };
  }
  if (
    voters.some(
      (voter) =>
        !voter.name ||
        !voter.membershipId ||
        (voter.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(voter.email))
    )
  ) {
    return {
      error: 'Each voter needs a name and membership ID; voter emails must be valid.',
    };
  }

  const memberIds = voters.map((voter) => voter.membershipId.toLowerCase());
  if (new Set(memberIds).size !== memberIds.length) {
    return { error: 'Voter membership IDs must be unique.' };
  }

  if (requireComplete) {
    if (!branches.length) return { error: 'Add at least one branch.' };
    if (!posts.length) return { error: 'Add at least one election post.' };
    if (posts.some((post) => post.candidates.length < 2)) {
      return { error: 'Each post must have at least two candidates.' };
    }
    if (!voters.length) return { error: 'Add at least one voter.' };
    if (
      voters.some(
        (voter) => voter.branch && !branches.includes(voter.branch)
      )
    ) {
      return { error: 'Each voter branch must match a configured branch.' };
    }
  }

  return {
    data: {
      electionName,
      cooperativeName,
      electionDate,
      ...(hasElectionStartAt ? { electionStartAt, electionEndAt } : {}),
      electionSuperAdminEmail,
      branches,
      posts,
      voters,
    },
  };
}

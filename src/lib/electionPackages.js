export function normalizeElectionCategory(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function priceElectionPackage(
  electionPackage,
  candidateCount,
  voterCount
) {
  return Math.round(
    Number(electionPackage.basePrice || 0) +
    Math.max(0, Number(candidateCount || 0)) *
      Number(electionPackage.candidateUnitPrice || 0) +
    Math.max(0, Number(voterCount || 0)) *
      Number(electionPackage.voterUnitPrice || 0)
  );
}

export function normalizeElectionPackage(body) {
  const name = String(body?.name || '').trim();
  const category = normalizeElectionCategory(body?.category);
  const candidateLimit = Number(body?.candidateLimit);
  const voterLimit = Number(body?.voterLimit);
  const basePrice = Number(body?.basePrice);
  const candidateUnitPrice = Number(body?.candidateUnitPrice || 0);
  const voterUnitPrice = Number(body?.voterUnitPrice || 0);

  if (
    name.length < 2 ||
    !category ||
    !Number.isInteger(candidateLimit) ||
    candidateLimit < 1 ||
    !Number.isInteger(voterLimit) ||
    voterLimit < 1 ||
    !Number.isFinite(basePrice) ||
    basePrice < 0 ||
    !Number.isFinite(candidateUnitPrice) ||
    candidateUnitPrice < 0 ||
    !Number.isFinite(voterUnitPrice) ||
    voterUnitPrice < 0
  ) {
    return {
      error:
        'Enter a package name/category, positive candidate and voter limits, and valid non-negative prices.',
    };
  }

  return {
    data: {
      name,
      category,
      candidateLimit,
      voterLimit,
      basePrice,
      candidateUnitPrice,
      voterUnitPrice,
      currency: 'KES',
      isActive: body?.isActive !== false,
    },
  };
}

export function auditActorName(entry, voterNames = new Map(), accountNames = new Map()) {
  if (entry.metadata?.actorName) return String(entry.metadata.actorName);
  if (entry.actorId && accountNames.has(String(entry.actorId))) {
    return accountNames.get(String(entry.actorId));
  }
  if (['voter_ballot_accessed', 'voter_booth_session_started'].includes(entry.action)) {
    return voterNames.get(String(entry.metadata?.membershipId || '')) || '';
  }
  return '';
}

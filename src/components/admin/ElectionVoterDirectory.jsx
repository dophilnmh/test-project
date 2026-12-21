'use client';

import { useEffect, useState } from 'react';

async function readResponse(response) {
  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Unable to complete this request.');
  }
  return data;
}

export default function ElectionVoterDirectory({
  electionId,
  electionName,
  voters: initialVoters,
  defaultOpen = false,
  showPhone = true,
  showFullCodes = false,
  canResend = false,
  physicalVotingEnabled = false,
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [voters, setVoters] = useState(
    Array.isArray(initialVoters) ? initialVoters : []
  );
  const [loaded, setLoaded] = useState(Array.isArray(initialVoters));
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [busyMembershipId, setBusyMembershipId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (Array.isArray(initialVoters)) {
      setVoters(initialVoters);
      setLoaded(true);
    }
  }, [initialVoters]);

  useEffect(() => {
    if (!isOpen || loaded) return undefined;

    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/elections/${electionId}/voters`, { cache: 'no-store' })
      .then(readResponse)
      .then((data) => {
        if (active) {
          setVoters(data.voters || []);
          setLoaded(true);
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load voters.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [electionId, isOpen, loaded]);

  async function resendCode(voter) {
    setBusyMembershipId(voter.membershipId);
    setError('');
    setMessage('');
    try {
      const data = await readResponse(
        await fetch(`/api/elections/${electionId}/voters/resend-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ membershipId: voter.membershipId }),
        })
      );
      setMessage(data.message);
    } catch (sendError) {
      setError(sendError.message || 'Unable to resend the voting code.');
    } finally {
      setBusyMembershipId('');
    }
  }

  const query = search.trim().toLowerCase();
  const matchingVoters = voters.filter((voter) =>
    [voter.name, voter.membershipId, voter.branch, voter.className].some((value) =>
      String(value || '').toLowerCase().includes(query)
    )
  );

  return (
    <section className="space-y-3">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
      >
        {isOpen ? 'Hide voter search' : 'Search voters'}
      </button>
      {isOpen ? (
        <div className="space-y-3 rounded-lg border border-border p-3">
          <div>
            <h4 className="font-semibold">Voter directory · {electionName}</h4>
            <p className="mt-1 text-sm text-muted-foreground">
              Search by voter name or{' '}
              {physicalVotingEnabled ? 'admission / member number.' : 'Member No.'}{' '}
              {showFullCodes
                ? 'Full voting codes are visible to the Platform Owner.'
                : 'Voting codes are hidden from this account.'}{' '}
              {canResend
                ? 'Resend sends the code and ballot link to the phone on record.'
                : 'Voter records are read-only for this account.'}
            </p>
          </div>
          <label className="block text-sm">
            Search voters
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={
                physicalVotingEnabled
                  ? 'Voter name or admission number'
                  : 'Voter name or Member No'
              }
              aria-label={`Search ${electionName} voters by name or ${
                physicalVotingEnabled ? 'admission number' : 'Member No'
              }`}
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
            />
          </label>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {message ? <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p> : null}
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading voters…</p>
          ) : matchingVoters.length ? (
            <div className="max-h-80 space-y-2 overflow-auto">
              {matchingVoters.map((voter) => (
                <div
                  key={voter.membershipId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"
                >
                  <div className="min-w-48 flex-1">
                    <p className="font-medium">{voter.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {voter.membershipId}
                      {voter.className ? ` · ${voter.className}` : ''}
                      {voter.branch ? ` · ${voter.branch}` : ''}
                      {showPhone
                        ? ` · ${voter.phone || 'No phone number'}`
                        : ''}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Voting code: <code>{voter.votingCode || '(###)'}</code>
                    </p>
                  </div>
                  {canResend ? (
                    <button
                      type="button"
                      disabled={
                        !(voter.phone || voter.hasPhone) ||
                        busyMembershipId === voter.membershipId
                      }
                      onClick={() => resendCode(voter)}
                      className="dashboard-feature-action rounded-lg px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busyMembershipId === voter.membershipId
                        ? 'Sending…'
                        : 'Resend code by SMS'}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
              {voters.length
                ? 'No voters match your search.'
                : 'No voters have been uploaded for this election.'}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}

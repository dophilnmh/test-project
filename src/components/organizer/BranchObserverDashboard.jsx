'use client';

import { useCallback, useEffect, useState } from 'react';

async function readResponse(response) {
  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Unable to load branch election progress.');
  }
  return data;
}

export default function BranchObserverDashboard({ electionId, branchName }) {
  const [turnout, setTurnout] = useState(null);
  const [results, setResults] = useState(null);
  const [resultsError, setResultsError] = useState('');
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const [turnoutFetch, resultsFetch] = await Promise.allSettled([
        fetch(`/api/elections/${electionId}/turnout`, { cache: 'no-store' }),
        fetch(`/api/elections/${electionId}/results`, { cache: 'no-store' }),
      ]);
      if (turnoutFetch.status === 'rejected') throw turnoutFetch.reason;
      const turnoutData = await readResponse(turnoutFetch.value);
      setTurnout(turnoutData.turnout);

      try {
        if (resultsFetch.status === 'rejected') throw resultsFetch.reason;
        const resultsData = await readResponse(resultsFetch.value);
        setResults(resultsData);
        setResultsError('');
      } catch (resultsLoadError) {
        setResults(null);
        setResultsError(
          resultsLoadError.message || 'Unable to load branch results.'
        );
      }
    } catch (loadError) {
      setError(loadError.message || 'Unable to load branch election progress.');
    }
  }, [electionId]);

  useEffect(() => {
    let active = true;
    const initialLoad = window.setTimeout(() => {
      if (active) loadDashboard();
    }, 0);
    const interval = window.setInterval(() => {
      if (active) loadDashboard();
    }, 30_000);
    return () => {
      active = false;
      window.clearTimeout(initialLoad);
      window.clearInterval(interval);
    };
  }, [loadDashboard]);

  const leaders = (results?.posts || [])
    .map((post) => {
      if (post.winner.status === 'tie') {
        return `${post.name}: tied - ${post.winner.tiedCandidates.join(', ')}`;
      }
      if (post.winner.status === 'winner') {
        return `${post.name}: ${post.winner.name}`;
      }
      return '';
    })
    .filter(Boolean);

  return (
    <section className="mx-auto w-full max-w-3xl rounded-2xl border border-border bg-card p-5">
      {error ? (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <dl className="grid gap-4 sm:grid-cols-2">
        <div className="dashboard-stat">
          <dt className="text-sm text-muted-foreground">Branch</dt>
          <dd className="mt-1 text-lg font-semibold">{branchName || 'Branch not assigned'}</dd>
        </div>
        <div className="dashboard-stat">
          <dt className="text-sm text-muted-foreground">Voters in your branch</dt>
          <dd className="mt-1 text-lg font-semibold">{turnout?.totalVoters ?? '-'}</dd>
        </div>
        <div className="dashboard-stat">
          <dt className="text-sm text-muted-foreground">Have voted</dt>
          <dd className="mt-1 text-lg font-semibold">{turnout?.voted ?? '-'}</dd>
        </div>
        <div className="dashboard-stat">
          <dt className="text-sm text-muted-foreground">Have not voted</dt>
          <dd className="mt-1 text-lg font-semibold">{turnout?.notVoted ?? '-'}</dd>
        </div>
        <div className="dashboard-stat sm:col-span-2">
          <dt className="text-sm text-muted-foreground">Who is leading in your branch</dt>
          <dd className="mt-1 text-sm font-medium">
            {resultsError ? (
              <span role="status" className="font-normal text-muted-foreground">
                {resultsError}
              </span>
            ) : leaders.length
              ? leaders.map((leader) => <p key={leader}>{leader}</p>)
              : 'No votes yet in your branch. Please wait.'}
          </dd>
        </div>
      </dl>
    </section>
  );
}

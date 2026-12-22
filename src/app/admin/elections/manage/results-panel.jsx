'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatEastAfricaDate } from '@/lib/dateTime';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const PARTICIPATION_COLORS = ['#2563eb', '#cbd5e1'];

function SummaryCard({ label, value, detail }) {
  return (
    <article className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-bold tracking-tight">{value}</p>
      {detail ? (
        <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
      ) : null}
    </article>
  );
}

export default function ElectionResultsPanel({ elections }) {
  const [selectedElectionId, setSelectedElectionId] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lockedMessage, setLockedMessage] = useState('');

  const selectedElection = elections.find(
    (election) => String(election._id) === selectedElectionId
  );

  useEffect(() => {
    if (!elections.length) {
      setSelectedElectionId('');
      setResults(null);
      return;
    }

    if (
      !selectedElectionId ||
      !elections.some(
        (election) => String(election._id) === selectedElectionId
      )
    ) {
      setSelectedElectionId(String(elections[0]._id));
    }
  }, [elections, selectedElectionId]);

  useEffect(() => {
    if (!selectedElectionId) return undefined;

    let active = true;
    setResults(null);
    setError('');
    setLockedMessage('');
    setLoading(true);

    async function loadResults() {
      try {
        const response = await fetch(
          `/api/elections/${encodeURIComponent(selectedElectionId)}/results`,
          { cache: 'no-store' }
        );
        const data = await response.json();

        if (!active) return;
        if (response.status === 423) {
          setLockedMessage(
            data.message || 'Official results are not available yet.'
          );
          return;
        }
        if (!response.ok || !data?.success) {
          throw new Error(data?.message || 'Unable to load election results.');
        }

        setResults(data);
      } catch (loadError) {
        if (active) {
          setError(loadError.message || 'Unable to load election results.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadResults();
    return () => {
      active = false;
    };
  }, [selectedElectionId]);

  const participationData = useMemo(() => {
    if (!results?.summary) return [];
    return [
      { name: 'Participated', value: results.summary.totalVoted },
      { name: 'Not voted', value: results.summary.totalNotVoted },
    ];
  }, [results]);

  if (!elections.length) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
        <h2 className="font-semibold">No elections to report</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Once elections have been created, select one here to view its official results.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            Official results
          </p>
          <h2 className="mt-1 text-xl font-bold">Select an election</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Results are released only after voting is closed.
          </p>
        </div>
        <label className="w-full text-sm font-medium sm:max-w-md">
          Election
          <select
            value={selectedElectionId}
            onChange={(event) => setSelectedElectionId(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5"
          >
            {elections.map((election) => (
              <option key={election._id} value={String(election._id)}>
                {election.electionName} ·{' '}
                {String(election.lifecycleStatus || election.status)
                  .replaceAll('_', ' ')
                  .toUpperCase()}
              </option>
            ))}
          </select>
        </label>
      </section>

      {selectedElection ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/50 px-4 py-3 text-sm">
          <span className="font-semibold">{selectedElection.electionName}</span>
          <span className="text-muted-foreground">
            {selectedElection.cooperativeName}
            {selectedElection.electionDate
              ? ` · ${formatEastAfricaDate(selectedElection.electionDate)}`
              : ''}
          </span>
        </div>
      ) : null}

      {loading ? (
        <p role="status" className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
          Loading election results…
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {lockedMessage ? (
        <div role="status" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5">
          <h3 className="font-semibold text-amber-900 dark:text-amber-200">
            Results are not available yet
          </h3>
          <p className="mt-1 text-sm text-amber-800 dark:text-amber-200/80">
            {lockedMessage}
          </p>
        </div>
      ) : null}

      {results ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              label="Eligible voters"
              value={results.summary.totalEligible.toLocaleString()}
              detail={`${results.summary.totalBranches} branches`}
            />
            <SummaryCard
              label="Voter turnout"
              value={`${results.summary.turnoutPercentage}%`}
              detail={`${results.summary.totalVoted.toLocaleString()} participated`}
            />
            <SummaryCard
              label="Candidate votes"
              value={results.summary.totalVotesCast.toLocaleString()}
              detail={`${results.summary.totalPosts} contested posts`}
            />
            <SummaryCard
              label="Abstained responses"
              value={results.summary.totalAbstained.toLocaleString()}
              detail={`${results.summary.totalNotVoted.toLocaleString()} did not vote`}
            />
          </section>

          <section className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
            <article className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h3 className="font-semibold">Turnout by branch</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Participating voters as a percentage of eligible voters.
              </p>
              {results.branches.length ? (
                <div className="mt-4 h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={results.branches}
                      layout="vertical"
                      margin={{ top: 4, right: 20, bottom: 4, left: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        unit="%"
                        tick={{ fontSize: 12 }}
                      />
                      <YAxis
                        type="category"
                        dataKey="branch"
                        width={110}
                        tick={{ fontSize: 12 }}
                      />
                      <Tooltip
                        formatter={(value, _name, item) => [
                          `${value}% (${item.payload.totalVoted}/${item.payload.totalEligible})`,
                          'Turnout',
                        ]}
                      />
                      <Bar
                        dataKey="turnoutPercentage"
                        name="Turnout"
                        fill="#2563eb"
                        radius={[0, 6, 6, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">
                  No branch turnout data is available.
                </p>
              )}
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h3 className="font-semibold">Participation</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Voters who participated versus those who did not.
              </p>
              {results.summary.totalEligible ? (
                <>
                  <div className="mt-4 h-[220px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={participationData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={58}
                          outerRadius={82}
                          paddingAngle={3}
                        >
                          {participationData.map((item, index) => (
                            <Cell
                              key={item.name}
                              fill={PARTICIPATION_COLORS[index]}
                            />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="text-center text-2xl font-bold">
                    {results.summary.turnoutPercentage}%
                    <span className="mt-1 block text-xs font-normal text-muted-foreground">
                      turnout
                    </span>
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
                    {participationData.map((item, index) => (
                      <span key={item.name} className="inline-flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor: PARTICIPATION_COLORS[index],
                          }}
                        />
                        {item.name}: {item.value.toLocaleString()}
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">
                  This election has no registered voters.
                </p>
              )}
            </article>
          </section>

          <section className="space-y-4">
            <div>
              <h3 className="text-lg font-bold">Results by post</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Candidate vote counts, percentages, and winning outcomes.
              </p>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              {results.posts.map((post) => (
                <article
                  key={post.postId}
                  className="rounded-2xl border border-border bg-card p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 className="font-semibold">{post.name}</h4>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {post.totalVotesCast.toLocaleString()} votes cast
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        post.winner.status === 'winner'
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : post.winner.status === 'tie'
                            ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {post.winner.status === 'winner'
                        ? `Winner: ${post.winner.name}`
                        : post.winner.status === 'tie'
                          ? `TIE - Rerun Required: ${post.winner.tiedCandidates.join(', ')}`
                          : 'No votes'}
                    </span>
                  </div>

                  {post.candidates.length ? (
                    <div
                      className="mt-4 w-full"
                      style={{
                        height: Math.max(220, post.candidates.length * 46),
                      }}
                    >
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={post.candidates}
                          layout="vertical"
                          margin={{ top: 4, right: 24, bottom: 4, left: 8 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                          <XAxis type="number" allowDecimals={false} />
                          <YAxis
                            type="category"
                            dataKey="name"
                            width={120}
                            tick={{ fontSize: 12 }}
                          />
                          <Tooltip
                            formatter={(value, _name, item) => [
                              `${value} votes (${item.payload.percentage}%)`,
                              'Result',
                            ]}
                          />
                          <Bar
                            dataKey="votes"
                            name="Votes"
                            fill="#0f766e"
                            radius={[0, 6, 6, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-muted-foreground">
                      No candidates were configured for this post.
                    </p>
                  )}
                  <div className="mt-3 divide-y divide-border rounded-xl border border-border">
                    {post.candidates.map((candidate) => (
                      <div
                        key={candidate.candidateId}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                      >
                        <span>{candidate.name}</span>
                        <span className="font-medium tabular-nums">
                          {candidate.votes.toLocaleString()} · {candidate.percentage}%
                        </span>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}

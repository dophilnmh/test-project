'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { formatEastAfricaDate } from '@/lib/dateTime';

async function getData(response) {
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to load public results.');
  }
  return data;
}

export default function PublicElectionResults({ electionId }) {
  const [results, setResults] = useState(null);
  const [reports, setReports] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await getData(
          await fetch(`/api/elections/${electionId}/results`, {
            cache: 'no-store',
          })
        );
        if (!active) return;
        setResults(data);
        const reportData = await getData(
          await fetch(`/api/elections/${electionId}/reports?versions=1`, {
            cache: 'no-store',
          })
        );
        if (active) setReports(reportData.versions || []);
      } catch (loadError) {
        if (active) {
          setError(
            loadError.message === 'Public results unlock after the election closes.'
              ? 'Official results will be available after the election is closed.'
              : loadError.message?.toLowerCase().includes('locked')
                ? 'Results are locked until the election hosting payment is confirmed.'
                : loadError.message || 'Unable to load public results.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [electionId]);

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-background px-4 pb-12 pt-28 text-foreground sm:px-6">
        <div className="mx-auto max-w-5xl space-y-6">
          <header className="rounded-2xl border border-border bg-card p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              Public election results
            </p>
            <h1 className="mt-2 text-3xl font-bold">
              {results?.electionName || 'Election Results'}
            </h1>
            {results ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {results.cooperativeName} ·{' '}
                {formatEastAfricaDate(results.electionDate)}
              </p>
            ) : null}
          </header>

          {loading ? (
            <p role="status" className="rounded-lg border border-border p-4 text-sm">
              Loading public results…
            </p>
          ) : null}
          {error ? (
            <p role="status" className="rounded-lg border border-border p-4 text-sm">
              {error}
            </p>
          ) : null}

          {results ? (
            <>
              <section className="rounded-2xl border border-border bg-card p-5">
                <h2 className="text-lg font-semibold">Election summary</h2>
                <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <p>Branches: {results.summary.totalBranches}</p>
                  <p>Eligible voters: {results.summary.totalEligible}</p>
                  <p>Participated: {results.summary.totalVoted}</p>
                  <p>Did not vote: {results.summary.totalNotVoted}</p>
                  <p>Overall turnout: {results.summary.turnoutPercentage}%</p>
                  <p>Posts contested: {results.summary.totalPosts}</p>
                  <p>Candidate votes cast: {results.summary.totalVotesCast}</p>
                  <p>Abstained responses: {results.summary.totalAbstained}</p>
                </div>
              </section>

              {results.posts.map((post) => (
                <section
                  key={post.postId}
                  className="space-y-3 rounded-2xl border border-border bg-card p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="text-lg font-semibold">{post.name}</h2>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        post.winner.status === 'tie'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {post.winner.status === 'tie'
                        ? 'TIE — BOARD DECISION / RE-RUN'
                        : post.winner.status === 'winner'
                          ? `WINNER: ${post.winner.name}`
                          : 'NO VOTES RECORDED'}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Eligible: {post.totalEligible} · Voted: {post.totalVoted} ·
                    Abstained: {post.totalAbstained} · Did not vote:{' '}
                    {post.totalDidNotVote}
                  </p>
                  <div className="divide-y divide-border rounded-lg border border-border">
                    {post.candidates.map((candidate) => (
                      <div
                        key={candidate.candidateId}
                        className="flex justify-between gap-3 px-3 py-2 text-sm"
                      >
                        <span>{candidate.name}</span>
                        <span>
                          {candidate.votes} votes · {candidate.percentage}%
                        </span>
                      </div>
                    ))}
                  </div>
                  {post.winner.status === 'tie' ? (
                    <p className="text-sm text-amber-700 dark:text-amber-300">
                      Tied candidates: {post.winner.tiedCandidates.join(', ')}.
                      A re-run or Board decision is required.
                    </p>
                  ) : null}
                </section>
              ))}

              <section className="rounded-2xl border border-border bg-card p-5">
                <h2 className="text-lg font-semibold">Turnout by branch</h2>
                <div className="mt-3 space-y-2 text-sm">
                  {results.branches.map((branch) => (
                    <p key={branch.branch}>
                      {branch.branch}: {branch.totalVoted} / {branch.totalEligible}{' '}
                      voted ({branch.turnoutPercentage}%) ·{' '}
                      {branch.totalNotVoted} not voted
                    </p>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-border bg-card p-5">
                <h2 className="text-lg font-semibold">Official PDF reports</h2>
                {reports.length ? (
                  <div className="mt-3 space-y-3">
                    {reports.map((report) => (
                      <div
                        key={report._id}
                        className="rounded-lg border border-border p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p>
                            Version {report.version} ·{' '}
                            {new Date(report.generatedAt).toLocaleString()}
                          </p>
                          <a
                            href={`/api/elections/${electionId}/reports?version=${report.version}`}
                            className="text-primary underline"
                          >
                            Download PDF
                          </a>
                        </div>
                        <p className="mt-1 break-all text-xs text-muted-foreground">
                          Verification: {report.verificationCode} · SHA-256:{' '}
                          {report.fileHash}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground">
                    The official PDF report has not been generated yet.
                  </p>
                )}
              </section>
            </>
          ) : null}

          <Link
            href={`/elections/${electionId}/vote`}
            className="text-sm text-primary underline"
          >
            Election ballot
          </Link>
        </div>
      </main>
    </>
  );
}

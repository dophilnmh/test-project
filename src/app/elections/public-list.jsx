'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Vote } from 'lucide-react';
import { Layout } from '@/components/layout/Layout';
import { formatEastAfricaDateTime } from '@/lib/dateTime';

export default function PublicElectionList() {
  const [elections, setElections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadElections = async () => {
      try {
        const response = await fetch('/api/public/elections', {
          cache: 'no-store',
        });
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.message || 'Unable to load public elections.');
        }
        setElections(data.elections || []);
      } catch (loadError) {
        setError(loadError.message || 'Unable to load public elections.');
      } finally {
        setLoading(false);
      }
    };
    loadElections();
  }, []);

  return (
    <Layout>
      <section className="container mx-auto px-4 py-14 md:py-20">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
            Public Elections
          </p>
          <h1 className="mt-2 text-3xl font-bold text-foreground md:text-4xl">
            Elections open for voting
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground md:text-base">
            Select an open election to verify your voter details and access its ballot.
          </p>
          </div>
          <Link
            href="/elections/request"
            className="rounded-lg border border-border px-4 py-2 text-sm font-semibold text-primary hover:bg-muted"
          >
            Request an election
          </Link>
        </div>

        {error ? (
          <p role="alert" className="mb-5 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {loading ? (
          <p className="rounded-2xl border border-border bg-card/80 p-6 text-sm text-muted-foreground">
            Loading elections…
          </p>
        ) : null}
        {!loading && !error && elections.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-card/80 p-6 text-sm text-muted-foreground">
            There are no elections open for voting right now.
          </p>
        ) : null}

        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {elections.map((election) => (
            <article
              key={election._id}
              className="rounded-2xl border border-border bg-card/85 p-5 shadow-sm"
            >
              <span className="inline-flex rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                OPEN FOR VOTING
              </span>
              <h2 className="mt-3 text-xl font-semibold text-foreground">
                {election.electionName}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {election.cooperativeName}
              </p>
              <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
                <CalendarDays className="h-4 w-4 text-primary" />
                {election.electionStartAt || election.electionDate
                  ? formatEastAfricaDateTime(election.electionStartAt || election.electionDate)
                  : 'Date unavailable'}
              </p>
              <div className="mt-5 border-t border-border/70 pt-4">
                <Link
                  href={`/elections/${election._id}/vote`}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
                >
                  <Vote className="h-4 w-4" />
                  Vote
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>
    </Layout>
  );
}

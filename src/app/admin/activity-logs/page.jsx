'use client';

import { useEffect, useMemo, useState } from 'react';

const CATEGORY_OPTIONS = [
  'all',
  'auth',
  'users',
  'organizers',
  'events',
  'elections',
  'tickets',
  'payments',
  'settings',
  'system',
];

function formatLabel(value) {
  return String(value || 'unknown')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '-'
    : date.toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
}

export default function AdminActivityLogsPage() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 1,
  });

  const loadLogs = async () => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      category,
      page: String(page),
      limit: '50',
    });
    if (query.trim()) params.set('q', query.trim());
    if (from) params.set('from', from);
    if (to) params.set('to', `${to}T23:59:59`);

    try {
      const response = await fetch(`/api/admin/activity-logs?${params}`, {
        cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        setError(data.message || 'Unable to load activity logs');
        return;
      }
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      setPagination(data.pagination || pagination);
    } catch {
      setError('Unable to load activity logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [category, page]);

  useEffect(() => {
    setPage(1);
  }, [category, query, from, to]);

  const categoryCounts = useMemo(() => {
    return logs.reduce((counts, log) => {
      counts[log.category] = (counts[log.category] || 0) + 1;
      return counts;
    }, {});
  }, [logs]);

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold text-foreground">Activity Logs</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Review administrator, election, and ticket-verification activity.
        </p>
      </header>

      <div className="grid gap-3 rounded-2xl border border-border bg-card/80 p-4 md:grid-cols-4">
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Category
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
          >
            {CATEGORY_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {formatLabel(option)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          Search
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') loadLogs();
            }}
            placeholder="Actor, action, target..."
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
          />
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          From
          <input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
          />
        </label>
        <label className="space-y-1 text-xs font-medium text-muted-foreground">
          To
          <input
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
          />
        </label>
        <div className="md:col-span-4">
          <button
            type="button"
            onClick={() => {
              setPage(1);
              loadLogs();
            }}
            className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
          >
            Apply Filters
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-border bg-card/80">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="font-semibold text-foreground">Event Timeline</h2>
            <p className="text-xs text-muted-foreground">
              {pagination.total} matching activity entries
            </p>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            Categories on page:{' '}
            {Object.keys(categoryCounts).length
              ? Object.keys(categoryCounts).join(', ')
              : '-'}
          </div>
        </div>

        {loading ? (
          <p className="px-5 py-8 text-sm text-muted-foreground">
            Loading activity logs...
          </p>
        ) : logs.length === 0 ? (
          <p className="px-5 py-8 text-sm text-muted-foreground">
            No activity logs match these filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-5 py-3">Time</th>
                  <th className="px-5 py-3">Actor</th>
                  <th className="px-5 py-3">Activity</th>
                  <th className="px-5 py-3">Target</th>
                  <th className="px-5 py-3">Details</th>
                  <th className="px-5 py-3">IP address</th>
                  <th className="px-5 py-3">Location</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr
                    key={log.id}
                    className="border-b border-border/60 align-top last:border-0"
                  >
                    <td className="whitespace-nowrap px-5 py-4 text-muted-foreground">
                      {formatDate(log.createdAt)}
                    </td>
                    <td className="px-5 py-4">
                      <p className="font-medium text-foreground">
                        {log.actorName || log.actorEmail || 'System'}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatLabel(log.actorRole)}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex rounded-full border border-border px-2 py-1 text-xs font-medium text-foreground">
                        {formatLabel(log.category)}
                      </span>
                      <p className="mt-2 font-medium text-foreground">
                        {formatLabel(log.action)}
                      </p>
                      {log.outcome ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatLabel(log.outcome)}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-4">
                      <p className="text-foreground">
                        {log.targetLabel || '-'}
                      </p>
                      {log.targetType ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {log.targetType}
                        </p>
                      ) : null}
                    </td>
                    <td className="max-w-md px-5 py-4 text-muted-foreground">
                      {log.details || '-'}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs text-muted-foreground">
                      {log.ipAddress || 'Unavailable'}
                    </td>
                    <td className="min-w-52 px-5 py-4 text-xs text-muted-foreground">
                      {log.location || 'Location not known'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-border px-5 py-4">
          <button
            type="button"
            disabled={!pagination.hasPrevPage}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            className="rounded-lg border border-border px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            Previous
          </button>
          <span className="text-sm text-muted-foreground">
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <button
            type="button"
            disabled={!pagination.hasNextPage}
            onClick={() => setPage((current) => current + 1)}
            className="rounded-lg border border-border px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>
    </section>
  );
}

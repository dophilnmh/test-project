'use client';

import { useState } from 'react';

function formatStatus(status) {
  return String(status || 'pending')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function ElectionOrganizerVerificationReview({
  user,
  onReviewed,
  canReview = false,
  basePath = '/api/admin/users',
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(user.electionOrganizerVerificationNote || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const status = user.electionOrganizerVerificationStatus || 'pending';
  const userId = String(user._id || user.id || '');

  async function review(statusToSet) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(
        `${basePath}/${userId}/election-verification`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: statusToSet, note }),
        }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to update verification.');
      }
      setOpen(false);
      await onReviewed?.();
    } catch (reviewError) {
      setError(reviewError.message || 'Unable to update verification.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="space-y-1">
        <span className="block text-xs text-muted-foreground">
          {formatStatus(status)}
        </span>
        {canReview ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-xs font-semibold text-primary underline-offset-2 hover:underline"
          >
            Review
          </button>
        ) : null}
      </div>
      {open ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={`organizer-verification-title-${userId}`}
            className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-xl"
          >
            <h2
              id={`organizer-verification-title-${userId}`}
              className="text-lg font-semibold"
            >
              Manual election organiser verification
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {user.name || user.email} · {formatStatus(status)}
            </p>
            <label className="mt-5 block space-y-1 text-sm">
              Review note
              <textarea
                maxLength={1000}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className="min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2"
              />
            </label>
            {error ? (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => review('verified')}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
              >
                Verify
              </button>
              <button
                type="button"
                disabled={saving || !note.trim()}
                onClick={() => review('rejected')}
                className="rounded-lg border border-destructive/40 px-4 py-2 text-sm font-semibold text-destructive disabled:opacity-60"
              >
                Reject
              </button>
              {status !== 'pending' ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => review('pending')}
                  className="rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-60"
                >
                  Reset to pending
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="ml-auto rounded-lg border border-border px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}

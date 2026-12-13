'use client';

import { useState } from 'react';

function formatStatus(status) {
  return String(status || 'not_submitted')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function ElectionOrganizerKycReview({
  user,
  onReviewed,
  canReview = false,
}) {
  const [open, setOpen] = useState(false);
  const [kyc, setKyc] = useState(null);
  const [reviewNote, setReviewNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const status = canReview ? user.kycStatus || 'not_submitted' : 'restricted';

  async function loadDetails() {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/users/${user._id}/kyc`, {
        cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to load KYC details.');
      }
      setKyc(data.kyc);
      setReviewNote(data.kyc.reviewNote || '');
      setOpen(true);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load KYC details.');
    } finally {
      setLoading(false);
    }
  }

  async function review(statusToSet) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/users/${user._id}/kyc`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: statusToSet, reviewNote }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to review KYC.');
      }
      setKyc((current) => ({ ...current, ...data.kyc }));
      await onReviewed?.();
    } catch (reviewError) {
      setError(reviewError.message || 'Unable to review KYC.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="space-y-1">
        <span className="block text-xs text-muted-foreground">
          {status === 'restricted' ? 'Restricted' : formatStatus(status)}
        </span>
        {canReview && status !== 'not_submitted' ? (
          <button
            type="button"
            onClick={loadDetails}
            disabled={loading}
            className="text-xs font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-60"
          >
            {loading ? 'Loading…' : status === 'pending' ? 'Review' : 'View'}
          </button>
        ) : null}
      </div>
      {error && !open ? (
        <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>
      ) : null}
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
            aria-labelledby={`election-kyc-title-${user._id}`}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={`election-kyc-title-${user._id}`} className="text-lg font-semibold">
                  Election organizer identity review
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {user.name || user.email} · {formatStatus(kyc?.status)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close KYC review"
                className="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted"
              >
                Close
              </button>
            </div>
            {kyc ? (
              <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-muted-foreground">Legal name</dt><dd>{kyc.legalName}</dd></div>
                <div><dt className="text-muted-foreground">Country</dt><dd>{kyc.country}</dd></div>
                <div><dt className="text-muted-foreground">ID type</dt><dd>{kyc.idType}</dd></div>
                <div><dt className="text-muted-foreground">ID number</dt><dd>{kyc.idNumber}</dd></div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">Document</dt>
                  <dd>
                    <a className="font-semibold text-primary underline" href={kyc.documentUrl}>
                      Download {kyc.documentFileName}
                    </a>
                  </dd>
                </div>
              </dl>
            ) : null}
            {kyc?.status === 'pending' ? (
              <div className="mt-5 space-y-3">
                <label className="block space-y-1 text-sm">
                  Review note
                  <textarea
                    maxLength={1000}
                    value={reviewNote}
                    onChange={(event) => setReviewNote(event.target.value)}
                    className="min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => review('approved')}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={saving || !reviewNote.trim()}
                    onClick={() => review('rejected')}
                    className="rounded-lg border border-destructive/40 px-4 py-2 text-sm font-semibold text-destructive disabled:opacity-60"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ) : null}
            {kyc?.reviewNote ? (
              <p className="mt-4 rounded-lg bg-muted p-3 text-sm">
                Review note: {kyc.reviewNote}
              </p>
            ) : null}
            {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}
          </section>
        </div>
      ) : null}
    </>
  );
}

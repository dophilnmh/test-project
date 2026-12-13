'use client';

import { useEffect, useState } from 'react';

function formatIdType(value) {
  return value === 'passport' ? 'Passport' : 'National ID';
}

export default function OrganizerKycReviewDialog({
  organizer,
  onClose,
  onReviewed,
}) {
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewNote, setReviewNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/admin/organizers/${organizer.id}/kyc`, { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.message || 'Unable to load KYC submission.');
        }
        return data;
      })
      .then((data) => {
        if (active) {
          setRecord(data);
          setReviewNote(data.kyc.reviewNote || '');
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load KYC submission.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [organizer.id]);

  async function review(status) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/organizers/${organizer.id}/kyc`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, reviewNote }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to review KYC submission.');
      }
      await onReviewed();
      onClose();
    } catch (reviewError) {
      setError(reviewError.message || 'Unable to review KYC submission.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="organizer-kyc-title"
        className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-xl"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 id="organizer-kyc-title" className="text-xl font-bold">
              Organizer KYC review
            </h2>
            <p className="text-sm text-muted-foreground">
              {organizer.organizationName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded border border-border px-3 py-1 text-sm"
          >
            Close
          </button>
        </header>

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading private submission…</p>
        ) : record ? (
          <>
            <dl className="grid gap-3 rounded-lg border border-border p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Legal name</dt>
                <dd className="font-medium">{record.kyc.legalName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Country</dt>
                <dd className="font-medium">{record.kyc.country}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Document type</dt>
                <dd className="font-medium">{formatIdType(record.kyc.idType)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">ID / passport number</dt>
                <dd className="font-medium">{record.kyc.idNumber}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Organizer contact</dt>
                <dd className="font-medium">
                  {record.organizer.contactName} · {record.organizer.email}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Submission status</dt>
                <dd className="font-medium">{record.kyc.status}</dd>
              </div>
            </dl>

            <a
              href={record.kyc.documentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex rounded-lg border border-border px-3 py-2 text-sm font-semibold text-primary underline"
            >
              Open private ID document · {record.kyc.documentFileName}
            </a>

            {record.kyc.status === 'pending' ? (
              <>
                <label className="block space-y-1 text-sm">
                  Review note
                  <textarea
                    value={reviewNote}
                    maxLength={1000}
                    onChange={(event) => setReviewNote(event.target.value)}
                    placeholder="Required when rejecting"
                    rows={3}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => review('approved')}
                    className="rounded-lg bg-success px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    {saving ? 'Saving…' : 'Approve KYC'}
                  </button>
                  <button
                    type="button"
                    disabled={saving || !reviewNote.trim()}
                    onClick={() => review('rejected')}
                    className="rounded-lg bg-destructive px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    Reject and request resubmission
                  </button>
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Reviewed {record.kyc.reviewedAt
                  ? new Date(record.kyc.reviewedAt).toLocaleString()
                  : '—'}
                {record.kyc.reviewNote ? ` · ${record.kyc.reviewNote}` : ''}
              </p>
            )}
          </>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </section>
    </div>
  );
}

'use client';

import { useState } from 'react';

function formatStatus(status) {
  return String(status || 'not_submitted')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function ElectionVoterRegisterReview({ election, onReviewed }) {
  const [open, setOpen] = useState(false);
  const [register, setRegister] = useState(null);
  const [attested, setAttested] = useState(false);
  const [reviewNote, setReviewNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [failedDeliveries, setFailedDeliveries] = useState([]);
  const status = election.voterRegisterStatus || 'not_submitted';

  async function loadRegister() {
    setLoading(true);
    setError('');
    setMessage('');
    setFailedDeliveries([]);
    try {
      const response = await fetch(
        `/api/elections/${election._id}/voter-register-review`,
        { cache: 'no-store' }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to load the voter register.');
      }
      setRegister(data.register);
      setReviewNote(data.register.reviewNote || '');
      setAttested(false);
      setOpen(true);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load the voter register.');
    } finally {
      setLoading(false);
    }
  }

  async function review(statusToSet) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(
        `/api/elections/${election._id}/voter-register-review`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: statusToSet,
            reviewNote,
            confirmedAgainstOfficialRoster: attested,
            version: register?.version,
          }),
        }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to review the voter register.');
      }
      setRegister((current) => ({ ...current, ...data.register }));
      setMessage(data.message);
      setFailedDeliveries(data.delivery?.failed || []);
      await onReviewed?.();
    } catch (reviewError) {
      setError(reviewError.message || 'Unable to review the voter register.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-3">
        <p className="text-sm">
          Official roster review: <strong>{formatStatus(status)}</strong>
        </p>
        {status !== 'not_submitted' ? (
          <button
            type="button"
            disabled={loading}
            onClick={loadRegister}
            className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-60"
          >
            {loading ? 'Loading…' : 'Review voter register'}
          </button>
        ) : null}
      </div>
      {error && !open ? (
        <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>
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
            aria-labelledby={`register-review-title-${election._id}`}
            className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={`register-review-title-${election._id}`} className="text-lg font-semibold">
                  Official voter roster review
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {register?.electionName} · {register?.voters.length || 0} voters
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close voter-register review"
                className="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted"
              >
                Close
              </button>
            </div>
            {register ? (
              <>
                {!register.fingerprintMatches ? (
                  <p role="alert" className="mt-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                    The voter list changed after it was submitted. Reload and verify the current version.
                  </p>
                ) : null}
                <div className="mt-4 max-h-80 overflow-auto rounded-lg border border-border">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Full name</th>
                        <th className="px-3 py-2">Admission / member no.</th>
                        <th className="px-3 py-2">Branch</th>
                        <th className="px-3 py-2">Phone</th>
                        <th className="px-3 py-2">
                          {register.physicalVotingEnabled ? 'Class' : 'Identity number'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {register.voters.map((voter) => (
                        <tr key={`${voter.membershipId}-${voter.name}`}>
                          <td className="px-3 py-2">{voter.name}</td>
                          <td className="px-3 py-2">{voter.membershipId}</td>
                          <td className="px-3 py-2">{voter.branch || '—'}</td>
                          <td className="px-3 py-2">{voter.phone || '—'}</td>
                          <td className="px-3 py-2">
                            {(register.physicalVotingEnabled
                              ? voter.className
                              : voter.identityNumber) || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {register.status === 'pending_review' || register.status === 'rejected' ? (
                  <div className="mt-4 space-y-3">
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={attested}
                        onChange={(event) => setAttested(event.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-primary"
                      />
                      <span>
                        I independently compared this register with the institution&apos;s official roster.
                        The names, identification numbers, and branches match the source records
                        {register.physicalVotingEnabled ? ', including classes.' : '.'}
                      </span>
                    </label>
                    <label className="block space-y-1 text-sm">
                      Review note
                      <textarea
                        maxLength={1000}
                        value={reviewNote}
                        onChange={(event) => setReviewNote(event.target.value)}
                        className="min-h-20 w-full rounded-lg border border-input bg-background px-3 py-2"
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={saving || !attested || !register.fingerprintMatches || !register.voters.length}
                        onClick={() => review('approved')}
                        className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                      >
                        Approve roster and send SMS
                      </button>
                      <button
                        type="button"
                        disabled={saving || !reviewNote.trim()}
                        onClick={() => review('rejected')}
                        className="rounded-lg border border-destructive/40 px-4 py-2 text-sm font-semibold text-destructive disabled:opacity-60"
                      >
                        Reject register
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-sm">
                    Reviewed by {register.reviewedBy || 'Super Admin'}
                    {register.reviewNote ? ` · ${register.reviewNote}` : ''}
                  </p>
                )}
              </>
            ) : null}
            {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}
            {message ? <p role="status" className="mt-4 text-sm">{message}</p> : null}
            {failedDeliveries.length ? (
              <p className="mt-2 text-sm text-destructive">
                Failed member numbers: {failedDeliveries.join(', ')}
              </p>
            ) : null}
          </section>
        </div>
      ) : null}
    </>
  );
}

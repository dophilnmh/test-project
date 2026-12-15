'use client';

import { useState } from 'react';

function toLocalDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

async function readResponse(response) {
  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Unable to complete this request.');
  }
  return data;
}

export default function ElectionEndTimeAdjustment({ election, onRequested }) {
  const [open, setOpen] = useState(false);
  const [requestedEndAt, setRequestedEndAt] = useState(
    toLocalDateTime(
      new Date(new Date(election.electionEndAt).getTime() + 60 * 60 * 1000)
    )
  );
  const [reason, setReason] = useState('system_downtime');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requests = election.endTimeAdjustmentRequests || [];
  const pendingRequest = [...requests]
    .reverse()
    .find((item) => item.status === 'pending');
  const latestRequest = requests.at(-1);

  async function submitRequest(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const data = await readResponse(
        await fetch(`/api/elections/${election._id}/end-time-adjustment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestedEndAt: new Date(requestedEndAt).toISOString(),
            reason,
            details,
          }),
        })
      );
      setMessage(data.message);
      setDetails('');
      setOpen(false);
      await onRequested?.();
    } catch (requestError) {
      setError(requestError.message || 'Unable to submit the adjustment request.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="font-semibold">Adjust election end time</h4>
          <p className="mt-1 text-sm text-muted-foreground">
            Requests are reviewed by a platform Super Admin. Voting remains on its current
            schedule until the request is approved.
          </p>
        </div>
        {!pendingRequest ? (
          <button
            type="button"
            onClick={() => {
              setError('');
              setOpen((current) => !current);
            }}
            className="rounded-lg border border-primary/40 px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/5"
          >
            {open ? 'Cancel request' : 'Request adjustment'}
          </button>
        ) : null}
      </div>

      {pendingRequest ? (
        <p className="mt-3 rounded-lg bg-amber-500/10 p-3 text-sm">
          Request pending Super Admin review · proposed end{' '}
          {new Date(pendingRequest.requestedEndAt).toLocaleString()}
        </p>
      ) : latestRequest ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Latest request: {latestRequest.status}
          {latestRequest.reviewNote ? ` · ${latestRequest.reviewNote}` : ''}
        </p>
      ) : null}
      {message ? <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}

      {open && !pendingRequest ? (
        <form onSubmit={submitRequest} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Proposed new end time
            <input
              type="datetime-local"
              required
              min={toLocalDateTime(new Date())}
              value={requestedEndAt}
              onChange={(event) => setRequestedEndAt(event.target.value)}
              className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2"
            />
            <span className="mt-1 block text-xs text-muted-foreground">
              Must be later than the current scheduled end time.
            </span>
          </label>
          <label className="block text-sm">
            Reason category
            <select
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2"
            >
              <option value="system_downtime">Recover system downtime</option>
              <option value="other">Other valid reason</option>
            </select>
          </label>
          <label className="block text-sm sm:col-span-2">
            Explain the reason for the adjustment
            <textarea
              required
              minLength={5}
              maxLength={1000}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              placeholder={
                reason === 'system_downtime'
                  ? 'Describe the downtime and its impact on voting.'
                  : 'Explain the valid reason for requesting more voting time.'
              }
              className="mt-1 min-h-24 w-full rounded-lg border border-input bg-card px-3 py-2"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60 sm:justify-self-start"
          >
            {busy ? 'Submitting…' : 'Send to Super Admin'}
          </button>
        </form>
      ) : null}
    </section>
  );
}

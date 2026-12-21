'use client';

import { useState } from 'react';
import { canRequestElectionEndTimeAdjustment } from '@/lib/electionEndTime';
import { formatEastAfricaDateTime } from '@/lib/dateTime';

async function readResponse(response) {
  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Unable to complete this request.');
  }
  return data;
}

export default function ElectionEndTimeAdjustment({ election, onRequested }) {
  const [open, setOpen] = useState(false);
  const [requestedDuration, setRequestedDuration] = useState('5');
  const [durationUnit, setDurationUnit] = useState('minutes');
  const [reason, setReason] = useState('system_downtime');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requests = election.endTimeAdjustmentRequests || [];
  const pendingRequest = [...requests]
    .reverse()
    .find((item) => item.status === 'pending');
  const canRequest = canRequestElectionEndTimeAdjustment(election);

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
            requestedDuration: Number(requestedDuration),
            durationUnit,
            reason,
            details,
          }),
        })
      );
      setMessage(data.message);
      setRequestedDuration('5');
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
          <h4 className="font-semibold">{election.electionName}</h4>
          <p className="mt-1 text-sm text-muted-foreground">
            Submit a request while voting is open. A Super Admin reviews it and makes
            any schedule change; voting stays on the current schedule until approval.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Current scheduled end: {formatEastAfricaDateTime(election.electionEndAt)}
          </p>
        </div>
        {canRequest && !pendingRequest ? (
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
          Status: Pending Super Admin review · submitted{' '}
          {new Date(pendingRequest.requestedAt || pendingRequest.createdAt).toLocaleString()}
        </p>
      ) : null}
      {!canRequest && !pendingRequest ? (
        <p className="mt-3 text-sm text-muted-foreground">
          New requests can only be submitted while this election is ongoing and voting is open.
        </p>
      ) : null}
      {message ? <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}

      {requests.length ? (
        <div className="mt-4 space-y-2">
          <h5 className="text-sm font-semibold">Request history</h5>
          {[...requests].reverse().map((item) => (
            <article key={item._id} className="rounded-lg border border-border p-3 text-sm">
              <p className="font-medium">
                Status: {item.status === 'rejected' ? 'Declined' : item.status}
                {' · '}{new Date(item.requestedAt || item.createdAt).toLocaleString()}
              </p>
              <p className="mt-1 text-muted-foreground">
                Requested {item.requestedDuration
                  ? `${item.requestedDuration} ${item.durationUnit || 'minutes'}`
                  : `until ${formatEastAfricaDateTime(item.requestedEndAt)}`}
                {item.status === 'approved' && item.approvedEndAt
                  ? ` · Updated end: ${formatEastAfricaDateTime(item.approvedEndAt)}`
                  : ''}
              </p>
              {item.reviewNote ? (
                <p className="mt-1 text-muted-foreground">Super Admin note: {item.reviewNote}</p>
              ) : null}
              {item.reviewedAt ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Reviewed {new Date(item.reviewedAt).toLocaleString()}
                  {item.reviewedByEmail ? ` by ${item.reviewedByEmail}` : ''}
                </p>
              ) : null}
              {item.notificationError ? (
                <p className="mt-1 text-xs text-destructive">
                  The request status was saved, but its email notification could not be delivered.
                </p>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}

      {open && canRequest && !pendingRequest ? (
        <form onSubmit={submitRequest} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Additional time required
            <input
              type="number"
              min="1"
              step="1"
              required
              value={requestedDuration}
              onChange={(event) => setRequestedDuration(event.target.value)}
              className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2"
            />
          </label>
          <label className="block text-sm">
            Time unit
            <select
              value={durationUnit}
              onChange={(event) => setDurationUnit(event.target.value)}
              className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2"
            >
              <option value="minutes">Minutes</option>
              <option value="hours">Hours</option>
            </select>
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

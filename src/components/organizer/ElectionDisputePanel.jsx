'use client';

import { useCallback, useEffect, useState } from 'react';
import { disputeFileError } from '@/lib/electionDisputeLimits';

async function readJson(response) {
  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Unable to complete this request.');
  }
  return data;
}

export default function ElectionDisputePanel({ election }) {
  const [disputes, setDisputes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadDisputes = useCallback(async () => {
    try {
      const data = await readJson(
        await fetch(`/api/elections/${election._id}/disputes`, {
          cache: 'no-store',
        })
      );
      setDisputes(data.disputes || []);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load election disputes.');
    }
  }, [election._id]);

  useEffect(() => {
    loadDisputes();
  }, [loadDisputes]);

  async function submitDispute(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const fileError = disputeFileError(formData.getAll('evidence'));
    if (fileError) {
      setError(fileError);
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const data = await readJson(
        await fetch(`/api/elections/${election._id}/disputes`, {
          method: 'POST',
          body: formData,
        })
      );
      form.reset();
      setMessage(data.message || 'Dispute submitted for review.');
      await loadDisputes();
    } catch (submitError) {
      setError(submitError.message || 'Unable to submit the dispute.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteDispute(dispute) {
    if (!window.confirm('Delete this dispute and its evidence? This cannot be undone.')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const data = await readJson(await fetch(`/api/elections/${election._id}/disputes/${dispute._id}`, { method: 'DELETE' }));
      setDisputes((current) => current.filter((item) => item._id !== dispute._id));
      setMessage(data.message);
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-border bg-background p-4">
      <div>
        <h4 className="font-semibold">Disputes and evidence</h4>
        <p className="mt-1 text-sm text-muted-foreground">
          File an election dispute with a written statement and supporting JPEG,
          PNG, PDF, or short MP4 evidence. Files are encrypted and available to
          participants according to the dispute&apos;s forwarding stage.
        </p>
      </div>

      {message ? (
        <p role="status" className="text-sm text-emerald-700">{message}</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">{error}</p>
      ) : null}

      <form onSubmit={submitDispute} className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Dispute title
          <input
            name="title"
            required
            minLength={5}
            maxLength={150}
            className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          Category
          <select
            name="category"
            required
            defaultValue="voting"
            className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2"
          >
            <option value="voting">Voting</option>
            <option value="voter_register">Voter register</option>
            <option value="eligibility">Eligibility</option>
            <option value="payment">Payment</option>
            <option value="security">Security</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label className="block text-sm sm:col-span-2">
          Statement
          <textarea
            name="statement"
            required
            minLength={20}
            maxLength={5000}
            className="mt-1 min-h-28 w-full rounded-lg border border-input bg-card px-3 py-2"
          />
        </label>
        <label className="block text-sm sm:col-span-2">
          Optional evidence (up to 3 files, 4 MB each and 8 MB total; MP4 videos
          up to 30 seconds and 2 MB each)
          <input
            name="evidence"
            type="file"
            multiple
            accept="image/jpeg,image/png,application/pdf,video/mp4"
            className="mt-1 block w-full text-sm"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60 sm:justify-self-start"
        >
          {busy ? 'Submitting…' : 'Submit dispute'}
        </button>
      </form>

      <div className="space-y-3">
        <h5 className="text-sm font-semibold">Submitted cases</h5>
        {disputes.length ? disputes.map((dispute) => (
          <article
            key={dispute._id}
            className="rounded-lg border border-border p-3"
          >
            <div className="flex flex-wrap justify-between gap-2">
              <p className="font-medium">{dispute.title}</p>
              <span className="text-xs text-muted-foreground">
                {dispute.status.replaceAll('_', ' ')}
              </span>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
              {dispute.statement}
            </p>
            <div className="mt-2 flex flex-wrap gap-3 text-sm">
              {(dispute.evidence || []).map((item) => (
                <a
                  key={item.evidenceId}
                  href={`/api/elections/${election._id}/disputes/${dispute._id}/evidence/${item.evidenceId}`}
                  className="text-primary underline"
                >
                  {item.fileName}
                </a>
              ))}
            </div>
            {dispute.resolution ? (
              <p className="mt-2 text-sm">
                Super Admin decision: {dispute.resolution}
              </p>
            ) : null}
            <button type="button" disabled={busy} onClick={() => deleteDispute(dispute)} className="mt-3 rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive disabled:opacity-60">Delete dispute</button>
          </article>
        )) : (
          <p className="text-sm text-muted-foreground">No disputes filed.</p>
        )}
      </div>
    </section>
  );
}

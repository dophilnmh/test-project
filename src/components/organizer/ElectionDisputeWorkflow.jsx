'use client';

import { useCallback, useEffect, useState } from 'react';
import { disputeFileError } from '@/lib/electionDisputeLimits';

const nextLabels = {
  observer: 'Branch Admin',
  branch_admin: 'Election Organiser',
  organizer: 'Super Admin',
};

async function readJson(response) {
  const data = await response.json();
  if (!response.ok || !data.success) throw new Error(data.message || 'Unable to process dispute.');
  return data;
}

export default function ElectionDisputeWorkflow({ election, role }) {
  const [disputes, setDisputes] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const workflowRole = role === 'branch_observer'
    ? 'observer'
    : ['election_superadmin', 'organizer'].includes(role) ? 'organizer' : role;

  const load = useCallback(async () => {
    try {
      const data = await readJson(await fetch(`/api/elections/${election._id}/disputes`, { cache: 'no-store' }));
      setDisputes(data.disputes);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [election._id]);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const fileError = disputeFileError(values.getAll('evidence'));
    if (fileError) {
      setError(fileError);
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const data = await readJson(await fetch(`/api/elections/${election._id}/disputes`, {
        method: 'POST',
        body: values,
      }));
      form.reset();
      setMessage(data.message);
      await load();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  async function update(dispute, action, status) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const data = await readJson(await fetch(`/api/elections/${election._id}/disputes/${dispute._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, status }),
      }));
      setMessage(data.message);
      await load();
    } catch (updateError) {
      setError(updateError.message);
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
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <h2 className="text-lg font-bold">Disputes · {election.electionName}</h2>
      {message ? <p role="status" className="text-sm text-emerald-700">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {['observer', 'branch_admin', 'organizer', 'superadmin'].includes(workflowRole) ? (
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="workflow" value="1" />
          <label className="text-sm">Title
            <input name="title" required minLength={5} maxLength={150} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
          </label>
          <label className="text-sm">Category
            <select name="category" className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2">
              <option value="voting">Voting</option>
              <option value="voter_register">Voter register</option>
              <option value="eligibility">Eligibility</option>
              <option value="payment">Payment</option>
              <option value="security">Security</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="text-sm sm:col-span-2">Statement
            <textarea name="statement" required minLength={20} maxLength={5000} className="mt-1 min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2" />
          </label>
          <label className="text-sm sm:col-span-2">Optional evidence: up to 3 JPEG, PNG, PDF or MP4 files; 4 MB per document, 8 MB total. MP4 videos: maximum 30 seconds and 2 MB each.
            <input name="evidence" type="file" multiple accept="image/jpeg,image/png,application/pdf,video/mp4" className="mt-1 block w-full text-sm" />
          </label>
          <button type="submit" disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-60 sm:justify-self-start">Record dispute</button>
        </form>
      ) : null}
      {disputes.length ? disputes.map((dispute) => (
        <article key={dispute._id} className="space-y-2 rounded-lg border border-border p-3">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="font-semibold">{dispute.title}</h3>
            <span className="text-sm">{dispute.status === 'under_review' ? 'Solving' : dispute.status === 'resolved' ? 'Solved' : dispute.status.replaceAll('_', ' ')}</span>
          </div>
          <p className="whitespace-pre-wrap text-sm">{dispute.statement}</p>
          <p className="text-xs text-muted-foreground">
            {dispute.branchName ? `Branch: ${dispute.branchName} · ` : ''}
            Reached: {(dispute.workflowStage || 'superadmin').replaceAll('_', ' ')}
          </p>
          {(dispute.evidence || []).map((item) => (
            <a key={item.evidenceId} href={`/api/elections/${election._id}/disputes/${dispute._id}/evidence/${item.evidenceId}`} className="mr-3 text-sm text-primary underline">{item.fileName}</a>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => deleteDispute(dispute)} className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive disabled:opacity-60">Delete dispute</button>
            <button type="button" disabled={busy || dispute.status === 'under_review'} onClick={() => update(dispute, 'set_status', 'under_review')} className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-60">Solving</button>
            <button type="button" disabled={busy || dispute.status === 'resolved'} onClick={() => update(dispute, 'set_status', 'resolved')} className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-60">Solved</button>
            {dispute.workflowStage === workflowRole && nextLabels[workflowRole] ? (
              <button type="button" disabled={busy} onClick={() => update(dispute, 'forward')} className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-60">Forward to {nextLabels[workflowRole]}</button>
            ) : null}
          </div>
        </article>
      )) : <p className="text-sm text-muted-foreground">No disputes available.</p>}
    </section>
  );
}

'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import ElectionDeleteAction from '@/components/admin/ElectionDeleteAction';
import ElectionDisputePanel from '@/components/organizer/ElectionDisputePanel';
import ElectionVoterDirectory from '@/components/admin/ElectionVoterDirectory';
import {
  canApplyElectionEndTimeAdjustment,
  calculateExtendedEndTime,
  isElectionEnded,
} from '@/lib/electionEndTime';
import { formatEastAfricaDateTime } from '@/lib/dateTime';

const EMPTY_PACKAGE = {
  name: '',
  category: 'general',
  candidateLimit: 20,
  voterLimit: 1000,
  basePrice: 0,
  candidateUnitPrice: 0,
  voterUnitPrice: 0,
  currency: 'KES',
  isActive: true,
};

function money(amount, currency = 'KES') {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(Number(amount || 0));
}

async function readJson(response) {
  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Unable to complete this request.');
  }
  return data;
}

export default function ElectionAdminPage() {
  const [packages, setPackages] = useState([]);
  const [elections, setElections] = useState([]);
  const [payments, setPayments] = useState([]);
  const [disputes, setDisputes] = useState([]);
  const [form, setForm] = useState(EMPTY_PACKAGE);
  const [editingId, setEditingId] = useState('');
  const [busy, setBusy] = useState('');
  const [reviewEndAt, setReviewEndAt] = useState({});
  const [directEndTime, setDirectEndTime] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    setError('');
    const [packageResult, electionResult] = await Promise.allSettled([
      fetch('/api/election-packages', { cache: 'no-store' }).then(readJson),
      fetch('/api/elections/requests', { cache: 'no-store' }).then(readJson),
    ]);
    if (packageResult.status === 'fulfilled') {
      setPackages(packageResult.value.packages || []);
    }
    if (electionResult.status === 'fulfilled') {
      setElections(electionResult.value.elections || []);
      setPayments(electionResult.value.payments || []);
      setDisputes(electionResult.value.disputes || []);
    }
    const failures = [packageResult, electionResult]
      .filter((result) => result.status === 'rejected')
      .map((result) => result.reason?.message || 'Unable to load election administration.');
    if (failures.length) setError(failures.join(' '));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function editPackage(item) {
    setEditingId(item._id);
    setForm({
      name: item.name || '',
      category: item.category || 'general',
      candidateLimit: item.candidateLimit || 1,
      voterLimit: item.voterLimit || 1,
      basePrice: item.basePrice || 0,
      candidateUnitPrice: item.candidateUnitPrice || 0,
      voterUnitPrice: item.voterUnitPrice || 0,
      currency: item.currency || 'KES',
      isActive: Boolean(item.isActive),
    });
  }

  async function savePackage(event) {
    event.preventDefault();
    setBusy('package');
    setError('');
    setNotice('');
    try {
      const data = await readJson(
        await fetch('/api/election-packages', {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...form,
            packageId: editingId || undefined,
            candidateLimit: Number(form.candidateLimit),
            voterLimit: Number(form.voterLimit),
            basePrice: Number(form.basePrice),
            candidateUnitPrice: Number(form.candidateUnitPrice),
            voterUnitPrice: Number(form.voterUnitPrice),
          }),
        })
      );
      setNotice(editingId ? 'Package updated.' : 'Package created.');
      setForm(EMPTY_PACKAGE);
      setEditingId('');
      await loadData();
    } catch (saveError) {
      setError(saveError.message || 'Unable to save package.');
    } finally {
      setBusy('');
    }
  }

  async function reviewElection(election, action) {
    let rejectionReason = '';
    if (action === 'reject') {
      rejectionReason = window.prompt('Enter the decline reason for the organizer:') || '';
      if (!rejectionReason.trim()) return;
    } else if (!window.confirm(`Approve "${election.electionName}" and provision organizer access?`)) {
      return;
    }
    setBusy(String(election._id));
    setError('');
    setNotice('');
    try {
      const data = await readJson(
        await fetch(`/api/elections/${election._id}/${action === 'approve' ? 'approve' : 'reject'}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rejectionReason }),
        })
      );
      await loadData();
      if (data.smsSent === false) {
        setError(data.message || 'Election approved, but the SMS confirmation failed.');
      } else {
        setNotice(data.message || `Election ${action}d.`);
      }
    } catch (reviewError) {
      setError(reviewError.message || `Unable to ${action} election.`);
    } finally {
      setBusy('');
    }
  }

  async function confirmPayment(payment) {
    const verificationNote =
      window.prompt('Enter the receipt/reference and how this payment was verified:') || '';
    if (verificationNote.trim().length < 5) return;
    setBusy(String(payment._id));
    setError('');
    setNotice('');
    try {
      const data = await readJson(
        await fetch('/api/election-payments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentId: payment._id, verificationNote }),
        })
      );
      setNotice(data.message || 'Payment confirmed.');
      await loadData();
    } catch (confirmError) {
      setError(confirmError.message || 'Unable to confirm payment.');
    } finally {
      setBusy('');
    }
  }

  async function reviewDispute(dispute, status) {
    let resolution = '';
    if (['resolved', 'rejected'].includes(status)) {
      resolution =
        window.prompt(
          status === 'resolved'
            ? 'Enter the resolution and decision for this dispute:'
            : 'Enter the reason for rejecting this dispute:'
        ) || '';
      if (resolution.trim().length < 5) return;
    } else if (!window.confirm('Mark this dispute as under review?')) {
      return;
    }

    async function deleteDispute(dispute) {
      if (!window.confirm('Delete this dispute and its evidence? This cannot be undone.')) return;
      setBusy(`dispute:${dispute._id}`);
      setError('');
      setNotice('');
      try {
        const data = await readJson(await fetch(`/api/elections/${dispute.electionId}/disputes/${dispute._id}`, { method: 'DELETE' }));
        setDisputes((current) => current.filter((item) => item._id !== dispute._id));
        setNotice(data.message);
      } catch (deleteError) {
        setError(deleteError.message);
      } finally {
        setBusy('');
      }
    }

    const busyId = `dispute:${dispute._id}`;
    setBusy(busyId);
    setError('');
    setNotice('');
    try {
      const data = await readJson(
        await fetch(
          `/api/elections/${dispute.electionId}/disputes/${dispute._id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status, resolution }),
          }
        )
      );
      setNotice(data.message || 'Dispute review saved.');
      await loadData();
    } catch (reviewError) {
      setError(reviewError.message || 'Unable to review this dispute.');
    } finally {
      setBusy('');
    }
  }

  async function reviewEndTimeAdjustment(
    election,
    adjustment,
    action,
    duration,
    unit
  ) {
    let reviewNote = '';
    if (action === 'reject') {
      reviewNote =
        window.prompt('Enter the reason for rejecting this end-time adjustment:') || '';
      if (!reviewNote.trim()) return;
    } else {
      const newEndAt = calculateExtendedEndTime(election.electionEndAt, Number(duration), unit);
      if (!newEndAt) {
        setError('Enter a positive whole number of minutes or hours.');
        return;
      }
      if (
        !window.confirm(
          `Approve "${election.electionName}" with a new end date and time of ${formatEastAfricaDateTime(newEndAt)}?`
        )
      ) {
        return;
      }
    }

    const requestBusyId = `${election._id}:${adjustment._id}`;
    setBusy(requestBusyId);
    setError('');
    setNotice('');
    try {
      const data = await readJson(
        await fetch(`/api/elections/${election._id}/end-time-adjustment`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: adjustment._id,
            action,
            reviewNote,
            ...(action === 'approve'
              ? { approvedDuration: Number(duration), approvedUnit: unit, expectedEndAt: election.electionEndAt }
              : {}),
          }),
        })
      );
      setNotice(data.message || `End-time adjustment ${action}d.`);
      await loadData();
    } catch (reviewError) {
      setError(reviewError.message || 'Unable to review this adjustment request.');
    } finally {
      setBusy('');
    }
  }

  async function extendElection(election) {
    const values = directEndTime[election._id] || {};
    const hours = Number(values.hours || 0);
    const minutes = Number(values.minutes || 0);
    const end = calculateExtendedEndTime(election.electionEndAt, hours * 60 + minutes, 'minutes');
    if (!Number.isSafeInteger(hours) || hours < 0 || !Number.isSafeInteger(minutes) || minutes < 0 || !end) {
      setError('Enter valid whole hours and minutes with at least one minute in total.');
      return;
    }
    if (!window.confirm(`Extend "${election.electionName}" until ${formatEastAfricaDateTime(end)}?`)) return;
    setBusy(`extend:${election._id}`);
    setError('');
    setNotice('');
    try {
      const data = await readJson(await fetch(`/api/elections/${election._id}/end-time-adjustment`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'extend', hours, minutes, expectedEndAt: election.electionEndAt }),
      }));
      setNotice(data.message);
      setDirectEndTime((current) => ({ ...current, [election._id]: {} }));
      await loadData();
    } catch (extendError) {
      setError(extendError.message || 'Unable to extend election time.');
    } finally {
      setBusy('');
    }
  }

  const pending = elections.filter(
    (election) => election.status === 'pending_approval'
  );
  const endTimeAdjustments = elections.flatMap((election) =>
    (election.endTimeAdjustmentRequests || [])
      .map((adjustment) => ({ election, adjustment }))
  ).sort(
    (left, right) =>
      new Date(right.adjustment.requestedAt || right.adjustment.createdAt) -
      new Date(left.adjustment.requestedAt || left.adjustment.createdAt)
  );
  const pendingEndTimeAdjustments = endTimeAdjustments.filter(
    ({ adjustment }) => adjustment.status === 'pending'
  );
  const openDisputes = disputes.filter((dispute) =>
    ['open', 'under_review'].includes(dispute.status)
  );

  return (
    <>
      <main className="min-h-screen bg-background px-4 pb-12 pt-28 text-foreground sm:px-6">
        <div className="mx-auto max-w-6xl space-y-7">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
                System Owner
              </p>
              <h1 className="mt-2 text-3xl font-bold">Election hosting</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Manage package terms, review election requests, and verify hosting payments.
              </p>
            </div>
            <Link href="/admin/elections/manage" className="text-sm text-primary underline">
              Election workspace
            </Link>
          </header>

          {error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}
          {notice ? <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">{notice}</p> : null}

          <section className="grid gap-6 lg:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]">
            <form onSubmit={savePackage} className="space-y-4 rounded-2xl border border-border bg-card p-5">
              <h2 className="text-xl font-semibold">{editingId ? 'Edit package' : 'Create package'}</h2>
              <label className="block text-sm">Package name
                <input required value={form.name} onChange={(event) => setField('name', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
              </label>
              <label className="block text-sm">Election category
                <input required value={form.category} onChange={(event) => setField('category', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" placeholder="general or all" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                {[
                  ['candidateLimit', 'Candidate limit'],
                  ['voterLimit', 'Voter limit'],
                  ['basePrice', 'Base price (KES)'],
                  ['candidateUnitPrice', 'Price per candidate'],
                  ['voterUnitPrice', 'Price per voter'],
                ].map(([key, label]) => (
                  <label key={key} className="text-sm">{label}
                    <input type="number" min="0" required value={form[key]} onChange={(event) => setField(key, event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.isActive} onChange={(event) => setField('isActive', event.target.checked)} />
                Available for new requests
              </label>
              <div className="flex gap-2">
                <button disabled={busy === 'package'} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
                  {busy === 'package' ? 'Saving…' : editingId ? 'Save package' : 'Create package'}
                </button>
                {editingId ? <button type="button" onClick={() => { setEditingId(''); setForm(EMPTY_PACKAGE); }} className="rounded-lg border border-border px-4 py-2 text-sm">Cancel</button> : null}
              </div>
            </form>

            <div className="space-y-3">
              <h2 className="text-xl font-semibold">Hosting packages</h2>
              {packages.length ? packages.map((item) => (
                <article key={item._id} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{item.name} · {item.category}</h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Up to {item.candidateLimit} candidates / {item.voterLimit.toLocaleString()} voters · Base {money(item.basePrice)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {money(item.candidateUnitPrice)} / candidate · {money(item.voterUnitPrice)} / voter · {item.isActive ? 'Active' : 'Inactive'}
                      </p>
                    </div>
                    <button type="button" onClick={() => editPackage(item)} className="rounded-lg border border-border px-3 py-1.5 text-sm">Edit</button>
                  </div>
                </article>
              )) : <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No packages configured yet.</p>}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Pending election requests ({pending.length})</h2>
            {pending.length ? pending.map((election) => (
              <article key={election._id} className="rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-semibold">{election.electionName}</h3>
                    <p className="text-sm text-muted-foreground">{election.cooperativeName} · {election.electionCategory} · {formatEastAfricaDateTime(election.electionStartAt || election.electionDate)} – {election.electionEndAt ? formatEastAfricaDateTime(election.electionEndAt) : 'End time not set'}</p>
                    <p className="mt-2 text-sm">Organizer: {election.organizerName} · {election.electionSuperAdminEmail} · {election.organizerPhone}</p>
                    <p className="text-sm">Organization: {election.organizerOrganization || election.cooperativeName}</p>
                    <p className="text-sm">Package: {election.packageSnapshot?.name} · {money(election.packageSnapshot?.amount, election.packageSnapshot?.currency)}</p>
                    <p className="text-xs text-muted-foreground">Expected: {election.expectedCandidateCount} candidates / {election.expectedVoterCount.toLocaleString()} voters</p>
                    <p className="mt-2 text-xs text-muted-foreground">Branches: {(election.branches || []).join(', ')}</p>
                    <p className="text-xs text-muted-foreground">Posts: {(election.postNames || []).join(', ')}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" disabled={busy === election._id} onClick={() => reviewElection(election, 'approve')} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">Approve</button>
                    <button type="button" disabled={busy === election._id} onClick={() => reviewElection(election, 'reject')} className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive disabled:opacity-60">Decline</button>
                  </div>
                </div>
              </article>
            )) : <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No pending requests.</p>}
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-semibold">
              Election disputes ({openDisputes.length})
            </h2>
            {disputes.length ? disputes.map((dispute) => {
              const election = elections.find(
                (item) => String(item._id) === String(dispute.electionId)
              );
              const busyId = `dispute:${dispute._id}`;
              return (
                <article
                  key={dispute._id}
                  className="space-y-3 rounded-xl border border-border bg-card p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h3 className="font-semibold">{dispute.title}</h3>
                      <p className="text-sm text-muted-foreground">
                        {election?.electionName || 'Election'} · {dispute.category.replaceAll('_', ' ')} · filed by {dispute.filedByEmail}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm">{dispute.statement}</p>
                      <div className="mt-3 flex flex-wrap gap-3 text-sm">
                        {(dispute.evidence || []).map((evidence) => (
                          <a
                            key={evidence.evidenceId}
                            href={`/api/elections/${dispute.electionId}/disputes/${dispute._id}/evidence/${evidence.evidenceId}`}
                            className="text-primary underline"
                          >
                            {evidence.fileName} · SHA-256 {evidence.sha256.slice(0, 12)}…
                          </a>
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Status: {dispute.status.replaceAll('_', ' ')}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy === busyId} onClick={() => deleteDispute(dispute)} className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive disabled:opacity-60">Delete dispute</button>
                      {['open', 'under_review'].includes(dispute.status) ? <>
                      <button
                        type="button"
                        disabled={busy === busyId || dispute.status === 'under_review'}
                        onClick={() => reviewDispute(dispute, 'under_review')}
                        className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-60"
                      >
                        Mark under review
                      </button>
                      <button
                        type="button"
                        disabled={busy === busyId}
                        onClick={() => reviewDispute(dispute, 'resolved')}
                        className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        disabled={busy === busyId}
                        onClick={() => reviewDispute(dispute, 'rejected')}
                        className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive disabled:opacity-60"
                      >
                        Reject
                      </button>
                      </> : null}
                    </div>
                  </div>
                  {dispute.resolution ? (
                    <p className="text-sm text-muted-foreground">{dispute.resolution}</p>
                  ) : null}
                </article>
              );
            }) : (
              <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                No open election disputes.
              </p>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Adjust running election time</h2>
            {elections.filter((election) => election.status === 'activated' && election.votingStatus === 'open' && election.lifecycleStatus !== 'completed' && new Date(election.electionEndAt) > new Date()).map((election) => (
              <div key={election._id} className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
                <div className="flex-1"><h3 className="font-semibold">{election.electionName}</h3><p className="text-sm">Current end: {formatEastAfricaDateTime(election.electionEndAt)}</p></div>
                {['hours', 'minutes'].map((unit) => (
                  <label key={unit} className="text-sm capitalize">{unit}
                    <input type="number" min="0" step="1" value={directEndTime[election._id]?.[unit] || ''} onChange={(event) => setDirectEndTime((current) => ({ ...current, [election._id]: { ...current[election._id], [unit]: event.target.value } }))} className="mt-1 block w-24 rounded-lg border border-input bg-background px-3 py-2" />
                  </label>
                ))}
                <button type="button" disabled={busy === `extend:${election._id}`} onClick={() => extendElection(election)} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">Add time and save</button>
              </div>
            ))}
          </section>

          <section id="election-time-requests" className="space-y-3">
            <h2 className="text-xl font-semibold">
              Election time extension requests ({pendingEndTimeAdjustments.length} pending)
            </h2>
            {endTimeAdjustments.length ? endTimeAdjustments.map(
              ({ election, adjustment }) => {
                const requestBusyId = `${election._id}:${adjustment._id}`;
                const requestedAt =
                  adjustment.requestedAt || adjustment.createdAt;
                const selected = reviewEndAt[adjustment._id] || {
                  duration: adjustment.requestedDuration || '',
                  unit: adjustment.durationUnit || 'minutes',
                };
                const proposedEndAt = calculateExtendedEndTime(
                  election.electionEndAt, Number(selected.duration), selected.unit
                );
                const eligibleForApproval =
                  adjustment.status === 'pending' &&
                  proposedEndAt &&
                  canApplyElectionEndTimeAdjustment(
                    election,
                    proposedEndAt
                  );
                return (
                  <article
                    key={requestBusyId}
                    className="rounded-xl border border-border bg-card p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0">
                        <h3 className="font-semibold">{election.electionName}</h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                          Status: {adjustment.status === 'rejected' ? 'Declined' : adjustment.status}
                          {' · '}Submitted {requestedAt ? new Date(requestedAt).toLocaleString() : 'date unavailable'}
                        </p>
                        <p className="mt-1 text-sm">
                          Organizer: {adjustment.requestedByName || election.organizerName || 'Election organizer'}
                          {' · '}{adjustment.requestedByEmail}
                          {election.organizerPhone ? ` · ${election.organizerPhone}` : ''}
                        </p>
                        <p className="mt-1 text-sm">
                          Additional time requested:{' '}
                          {adjustment.requestedDuration
                            ? `${adjustment.requestedDuration} ${adjustment.durationUnit || 'minutes'}`
                            : 'See proposed end time'}
                          {' · '}Reason: {adjustment.reason === 'system_downtime'
                            ? 'System downtime'
                            : 'Other'}
                        </p>
                        <p className="mt-2 text-sm">{adjustment.details}</p>
                        <p className="mt-1 text-sm">
                          Original end: {formatEastAfricaDateTime(
                            adjustment.originalEndAt || election.electionEndAt
                          )}
                          {' · '}Requested end: {formatEastAfricaDateTime(adjustment.requestedEndAt)}
                          {adjustment.approvedEndAt
                            ? ` · Approved end: ${formatEastAfricaDateTime(adjustment.approvedEndAt)}`
                            : ''}
                        </p>
                        {adjustment.reviewedAt ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Reviewed {new Date(adjustment.reviewedAt).toLocaleString()}
                            {adjustment.reviewedByEmail ? ` by ${adjustment.reviewedByEmail}` : ''}
                            {adjustment.reviewNote ? ` · ${adjustment.reviewNote}` : ''}
                          </p>
                        ) : null}
                        {adjustment.status === 'pending' ? (
                          <div className="mt-3 flex max-w-sm gap-2">
                          <label className="block flex-1 text-sm">
                            Additional time
                            <input
                              type="number"
                              required
                              min="1"
                              step="1"
                              value={selected.duration}
                              onChange={(event) =>
                                setReviewEndAt((current) => ({
                                  ...current,
                                  [adjustment._id]: { ...selected, duration: event.target.value },
                                }))
                              }
                              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                            />
                          </label>
                          <label className="block text-sm">
                            Unit
                            <select
                              value={selected.unit}
                              onChange={(event) => setReviewEndAt((current) => ({
                                ...current,
                                [adjustment._id]: { ...selected, unit: event.target.value },
                              }))}
                              className="mt-1 block rounded-lg border border-input bg-background px-3 py-2"
                            >
                              <option value="minutes">Minutes</option>
                              <option value="hours">Hours</option>
                            </select>
                          </label>
                          </div>
                        ) : null}
                        {adjustment.notificationError ? (
                          <p className="mt-2 text-xs text-destructive">
                            Organizer notification was not delivered: {adjustment.notificationError}
                          </p>
                        ) : null}
                      </div>
                      {adjustment.status === 'pending' ? (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy === requestBusyId || !eligibleForApproval}
                            onClick={() =>
                              reviewEndTimeAdjustment(
                                election,
                                adjustment,
                                'approve',
                                selected.duration,
                                selected.unit
                              )
                            }
                            className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy === requestBusyId}
                            onClick={() =>
                              reviewEndTimeAdjustment(election, adjustment, 'reject')
                            }
                            className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive disabled:opacity-60"
                          >
                            Decline
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                );
              }
            ) : (
              <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                No election time extension requests have been submitted.
              </p>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Election registry</h2>
            {elections.length ? elections.map((election) => (
              <article key={election._id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{election.electionName}</h3>
                    <p className="text-sm text-muted-foreground">{election.organizerName || election.electionSuperAdminEmail} · {election.packageSnapshot?.name || 'Legacy election'}</p>
                  </div>
                  <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold">{String(election.lifecycleStatus || election.status).replaceAll('_', ' ').toUpperCase()}</span>
                </div>
                <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                  <p>Approval: {String(election.status).replaceAll('_', ' ').toUpperCase()}</p>
                  <p>Payment: {String(election.paymentStatus || 'not_required').toUpperCase()}</p>
                  <p>Hosting amount: {money(election.packageSnapshot?.amount, election.packageSnapshot?.currency)}</p>
                  <p>Activation: {election.activatedAt ? new Date(election.activatedAt).toLocaleString() : 'Not activated'}</p>
                  <p>Voters: {election.voterCount} / {election.expectedVoterCount}</p>
                  <p>Candidates: {election.candidateCount} / {election.expectedCandidateCount}</p>
                  <p>Results: {election.votingStatus === 'closed' && election.paymentStatus === 'paid' ? 'Released' : election.votingStatus === 'closed' ? 'Locked pending payment' : 'Not completed'}</p>
                </div>
                {['draft', 'pending_approval', 'approved', 'rejected'].includes(election.status) &&
                election.votingStatus === 'closed' &&
                !election.openedAt ? (
                  <div className="mt-4">
                    <ElectionDeleteAction
                      electionId={election._id}
                      electionName={election.electionName}
                      onDeleted={loadData}
                    />
                  </div>
                ) : isElectionEnded(election) ? (
                  <div className="mt-4">
                    <ElectionDeleteAction
                      electionId={election._id}
                      electionName={election.electionName}
                      isEnded
                      onDeleted={loadData}
                    />
                  </div>
                ) : null}
                <div className="mt-4">
                  <ElectionVoterDirectory
                    electionId={election._id}
                    electionName={election.electionName}
                    showFullCodes
                    canResend
                  />
                </div>
                <div className="mt-4">
                  <ElectionDisputePanel election={election} />
                </div>
              </article>
            )) : <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No elections have been requested.</p>}
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Hosting payment records</h2>
            {payments.length ? payments.map((payment) => (
              <article key={payment._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
                <div className="min-w-0">
                  <p className="font-semibold">{elections.find((item) => String(item._id) === String(payment.electionId))?.electionName || 'Election'} · {money(payment.amount, payment.currency)}</p>
                  <p className="text-sm text-muted-foreground">{payment.method.toUpperCase()} · {payment.status.toUpperCase()} · {payment.reference}</p>
                  {payment.resultDesc ? <p className="text-xs text-muted-foreground">{payment.resultDesc}</p> : null}
                </div>
                {payment.status !== 'paid' ? <button type="button" disabled={busy === payment._id} onClick={() => confirmPayment(payment)} className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-60">Verify &amp; mark paid</button> : <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">Confirmed</span>}
              </article>
            )) : <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No hosting payments recorded.</p>}
          </section>
        </div>
      </main>
    </>
  );
}

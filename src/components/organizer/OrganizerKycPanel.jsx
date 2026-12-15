'use client';

import { useCallback, useEffect, useState } from 'react';

function formatStatus(status) {
  return String(status || 'not_submitted')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function OrganizerKycPanel({
  endpoint = '/api/organizer/kyc',
  scope = 'event',
}) {
  const [kyc, setKyc] = useState(null);
  const [form, setForm] = useState({
    legalName: '',
    country: '',
    idType: 'national_id',
    idNumber: '',
    document: null,
  });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadKyc = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(endpoint, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to load KYC status.');
      }
      setKyc(data.kyc);
      setForm((current) => ({
        ...current,
        legalName: data.kyc?.legalName || '',
        country: data.kyc?.country || '',
        idType: data.kyc?.idType || 'national_id',
      }));
    } catch (loadError) {
      setError(loadError.message || 'Unable to load KYC status.');
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    loadKyc();
  }, [loadKyc]);

  async function submitKyc(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setFeedback('');
    try {
      const payload = new FormData();
      payload.set('legalName', form.legalName);
      payload.set('country', form.country);
      payload.set('idType', form.idType);
      payload.set('idNumber', form.idNumber);
      payload.set('document', form.document);
      const response = await fetch(endpoint, {
        method: 'POST',
        body: payload,
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to submit KYC.');
      }
      setFeedback(data.message);
      setForm((current) => ({ ...current, idNumber: '', document: null }));
      await loadKyc();
    } catch (submitError) {
      setError(submitError.message || 'Unable to submit KYC.');
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit = !kyc || ['not_submitted', 'rejected'].includes(kyc.status);

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card/80 p-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Account verification
        </p>
        <h2 className="mt-1 text-xl font-semibold text-foreground">
          {scope === 'election' ? 'Election Organizer KYC' : 'Know Your Customer (KYC)'}
        </h2>
        {scope === 'election' ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Submit identity details for independent Super Admin review. Your ID number
            and document are encrypted and only accessible to Super Admins. Election
            activation requires KYC approval and approval of the voter register against
            the institution&apos;s official roster. Voter ID images are not collected.
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            Submit identity details for a manual Super Admin review. Your ID number
            and uploaded document are encrypted in storage and only accessible to
            Super Admins. Draft events remain available, but publishing and payout
            requests require approval.
          </p>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading verification status…</p>
      ) : (
        <p className="text-sm">
          Verification status:{' '}
          <strong>{formatStatus(kyc?.status || 'not_submitted')}</strong>
          {kyc?.idNumber ? ` · ID ${kyc.idNumber}` : ''}
        </p>
      )}
      {kyc?.reviewNote ? (
        <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
          Reviewer note: {kyc.reviewNote}
        </p>
      ) : null}
      {scope === 'election' && kyc?.status === 'pending' ? (
        <p className="text-sm text-muted-foreground">
          Activation remains locked until a platform Super Admin approves this
          submission. Super Admins review it from Admin → Users.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {feedback ? (
        <p role="status" className="text-sm text-success">
          {feedback}
        </p>
      ) : null}

      {canSubmit && !loading ? (
        <form onSubmit={submitKyc} className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            Legal name
            <input
              required
              maxLength={160}
              value={form.legalName}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  legalName: event.target.value,
                }))
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-sm">
            Country
            <input
              required
              maxLength={100}
              autoComplete="country-name"
              value={form.country}
              onChange={(event) =>
                setForm((current) => ({ ...current, country: event.target.value }))
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-sm">
            Identity document type
            <select
              value={form.idType}
              onChange={(event) =>
                setForm((current) => ({ ...current, idType: event.target.value }))
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2"
            >
              <option value="national_id">National ID</option>
              <option value="passport">Passport</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            ID / passport number
            <input
              required
              maxLength={100}
              autoComplete="off"
              value={form.idNumber}
              onChange={(event) =>
                setForm((current) => ({ ...current, idNumber: event.target.value }))
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-sm md:col-span-2">
            Identity document (JPEG, PNG, or PDF; maximum 4 MB)
            <input
              required
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  document: event.target.files?.[0] || null,
                }))
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2"
            />
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60 md:col-span-2 md:justify-self-start"
          >
            {submitting ? 'Submitting…' : 'Submit KYC for review'}
          </button>
        </form>
      ) : null}
    </section>
  );
}

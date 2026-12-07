'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Layout } from '@/components/layout/Layout';
import { priceElectionPackage } from '@/lib/electionPackages';

const INITIAL_FORM = {
  electionName: '',
  cooperativeName: '',
  organizerName: '',
  organizerEmail: '',
  organizerPhone: '',
  organizerOrganization: '',
  electionCategory: '',
  electionStartAt: '',
  electionEndAt: '',
  expectedCandidateCount: '',
  expectedVoterCount: '',
  branches: '',
  posts: '',
  packageId: '',
};

function splitLines(value) {
  return value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function ElectionRequestPage() {
  const [form, setForm] = useState(INITIAL_FORM);
  const [packages, setPackages] = useState([]);
  const [loadingPackages, setLoadingPackages] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [request, setRequest] = useState(null);

  useEffect(() => {
    let active = true;
    fetch('/api/election-packages', { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.message || 'Unable to load hosting packages.');
        }
        if (active) setPackages(data.packages || []);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load packages.');
      })
      .finally(() => {
        if (active) setLoadingPackages(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(
    () => [
      ...new Set([
        ...packages.map((item) => item.category).filter((value) => value !== 'all'),
        'general',
      ]),
    ],
    [packages]
  );
  const selectedPackage = packages.find(
    (item) => String(item._id) === form.packageId
  );
  const matchingPackages = packages.filter(
    (item) =>
      !form.electionCategory ||
      item.category === 'all' ||
      item.category === form.electionCategory
  );
  const quotedAmount = selectedPackage
    ? priceElectionPackage(
        selectedPackage,
        form.expectedCandidateCount,
        form.expectedVoterCount
      )
    : null;

  const setField = (field, value) =>
    setForm((previous) => ({ ...previous, [field]: value }));

  const submitRequest = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/elections/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          electionDate: form.electionStartAt
            ? new Date(form.electionStartAt).toISOString()
            : '',
          electionStartAt: form.electionStartAt
            ? new Date(form.electionStartAt).toISOString()
            : '',
          electionEndAt: form.electionEndAt
            ? new Date(form.electionEndAt).toISOString()
            : '',
          expectedCandidateCount: Number(form.expectedCandidateCount),
          expectedVoterCount: Number(form.expectedVoterCount),
          branches: splitLines(form.branches),
          posts: splitLines(form.posts),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to submit election request.');
      }
      sessionStorage.setItem(
        `election-request-${data.request.id}`,
        JSON.stringify({
          email: form.organizerEmail,
          accessToken: data.request.accessToken,
        })
      );
      setRequest({ ...data.request, message: data.message });
    } catch (submitError) {
      setError(submitError.message || 'Unable to submit election request.');
    } finally {
      setSubmitting(false);
    }
  };

  if (request) {
    return (
      <Layout>
        <main className="container mx-auto max-w-2xl px-4 py-16">
          <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              Request submitted
            </p>
            <h1 className="text-2xl font-bold">Your request is pending approval</h1>
            <p className="text-sm text-muted-foreground">{request.message}</p>
            <div className="rounded-xl border border-border bg-background p-4 text-sm">
              <p>Request reference: <code>{request.reference}</code></p>
              <p className="mt-1">Package: {request.packageName}</p>
              <p className="mt-1">Starts: {new Date(form.electionStartAt).toLocaleString()}</p>
              <p className="mt-1">Ends: {new Date(form.electionEndAt).toLocaleString()}</p>
              <p className="mt-1">Quoted hosting price: KES {request.amount.toLocaleString()}</p>
              {!request.emailSent ? (
                <p className="mt-3 break-all text-xs">
                  Private status token (save securely): <code>{request.accessToken}</code>
                </p>
              ) : null}
            </div>
            <Link
              href={`/elections/request/status?id=${request.id}`}
              className="inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
            >
              Track request
            </Link>
          </section>
        </main>
      </Layout>
    );
  }

  return (
    <Layout>
      <main className="container mx-auto max-w-3xl px-4 py-14 md:py-20">
        <form
          onSubmit={submitRequest}
          className="space-y-6 rounded-2xl border border-border bg-card p-6 md:p-8"
        >
          <header>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              Election hosting
            </p>
            <h1 className="mt-2 text-3xl font-bold">Request an election</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Submit your election details for System Owner approval. After approval, sign in to upload your voter workbook and pay the hosting fee.
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Already have an account?{' '}
              <Link
                href="/login?next=/elections/request"
                className="font-medium text-primary hover:underline"
              >
                Sign in
              </Link>
            </p>
          </header>

          {error ? <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}

          <section className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">Election name/title
              <input required minLength={2} maxLength={120} value={form.electionName} onChange={(event) => setField('electionName', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Organization/cooperative
              <input required value={form.cooperativeName} onChange={(event) => setField('cooperativeName', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Organizer/contact name
              <input required value={form.organizerName} onChange={(event) => setField('organizerName', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Organizer email
              <input required type="email" value={form.organizerEmail} onChange={(event) => setField('organizerEmail', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Organizer phone
              <input required type="tel" value={form.organizerPhone} onChange={(event) => setField('organizerPhone', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Organization name
              <input value={form.organizerOrganization} onChange={(event) => setField('organizerOrganization', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Election category/type
              <select required value={form.electionCategory} onChange={(event) => { setField('electionCategory', event.target.value); setField('packageId', ''); }} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2">
                <option value="">Select category</option>
                {categories.map((category) => <option key={category} value={category}>{category.replaceAll('-', ' ')}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">Election start date and time
              <input required type="datetime-local" value={form.electionStartAt} onChange={(event) => setField('electionStartAt', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Election end date and time
              <input required type="datetime-local" min={form.electionStartAt || undefined} value={form.electionEndAt} onChange={(event) => setField('electionEndAt', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Expected candidates
              <input required type="number" min="1" value={form.expectedCandidateCount} onChange={(event) => setField('expectedCandidateCount', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Expected voters
              <input required type="number" min="1" value={form.expectedVoterCount} onChange={(event) => setField('expectedVoterCount', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">Branches (one per line)
              <textarea required rows={4} value={form.branches} onChange={(event) => setField('branches', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
            <label className="text-sm font-medium">Posts (one per line, in voting order)
              <textarea required rows={4} value={form.posts} onChange={(event) => setField('posts', event.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
            </label>
          </section>

          <section className="rounded-xl border border-border bg-background p-4">
            <label className="text-sm font-semibold">Hosting package
              <select required value={form.packageId} onChange={(event) => setField('packageId', event.target.value)} disabled={loadingPackages} className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2">
                <option value="">{loadingPackages ? 'Loading packages…' : 'Select a package'}</option>
                {matchingPackages.map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.name} · up to {item.candidateLimit} candidates / {item.voterLimit} voters
                  </option>
                ))}
              </select>
            </label>
            {selectedPackage ? (
              <div className="mt-3 text-sm">
                <p>Base price: KES {Number(selectedPackage.basePrice).toLocaleString()}</p>
                <p>Candidate rate: KES {Number(selectedPackage.candidateUnitPrice).toLocaleString()} each · voter rate: KES {Number(selectedPackage.voterUnitPrice).toLocaleString()} each</p>
                <p className="mt-2 text-lg font-bold text-primary">
                  Estimated package price: KES {Number(quotedAmount || 0).toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  This quote will be fixed on submission and will not change if package pricing changes later.
                </p>
              </div>
            ) : null}
            {!loadingPackages && packages.length === 0 ? (
              <p className="mt-2 text-sm text-destructive">No hosting packages are currently available.</p>
            ) : null}
          </section>

          <button type="submit" disabled={submitting || loadingPackages || !matchingPackages.length} className="w-full rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60">
            {submitting ? 'Submitting request…' : 'Submit election request'}
          </button>
        </form>
      </main>
    </Layout>
  );
}

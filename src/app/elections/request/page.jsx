'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardList, Mail, ShieldCheck } from 'lucide-react';
import { toast } from 'react-toastify';
import { Layout } from '@/components/layout/Layout';
import { priceElectionPackage } from '@/lib/electionPackages';
import { formatEastAfricaDateTime, parseDateTime } from '@/lib/dateTime';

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
  expectedPostCount: '',
  branches: '',
  posts: [],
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
  const [fieldErrors, setFieldErrors] = useState({});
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
  const expectedPostCount = Number(form.expectedPostCount);
  const postInputCount =
    Number.isInteger(expectedPostCount) &&
    expectedPostCount > 0 &&
    expectedPostCount <= 100
      ? expectedPostCount
      : 0;
  const enteredPostCount = form.posts
    .slice(0, postInputCount)
    .filter((name) => name.trim()).length;
  const remainingPostCount = postInputCount - enteredPostCount;

  const setField = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }));
    setFieldErrors((previous) => {
      if (!previous[field]) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
  };
  const setExpectedPostCount = (value) => {
    setField('expectedPostCount', value);
    setFieldErrors((previous) => {
      if (!previous.posts) return previous;
      const next = { ...previous };
      delete next.posts;
      return next;
    });
  };
  const setPostName = (index, value) => {
    const posts = [...form.posts];
    posts[index] = value;
    setField('posts', posts);
  };
  const fieldError = (field) =>
    fieldErrors[field] ? (
      <span
        id={`field-error-${field}`}
        role="alert"
        className="mt-1.5 block text-xs font-medium text-destructive"
      >
        {fieldErrors[field]}
      </span>
    ) : null;
  const fieldAttributes = (field) => ({
    'aria-invalid': Boolean(fieldErrors[field]),
    'aria-describedby': fieldErrors[field]
      ? `field-error-${field}`
      : undefined,
  });

  const submitRequest = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setFieldErrors({});
    try {
      const response = await fetch('/api/elections/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          electionDate: form.electionStartAt
            ? parseDateTime(form.electionStartAt).toISOString()
            : '',
          electionStartAt: form.electionStartAt
            ? parseDateTime(form.electionStartAt).toISOString()
            : '',
          electionEndAt: form.electionEndAt
            ? parseDateTime(form.electionEndAt).toISOString()
            : '',
          expectedCandidateCount: Number(form.expectedCandidateCount),
          expectedVoterCount: Number(form.expectedVoterCount),
          expectedPostCount: Number(form.expectedPostCount),
          branches: splitLines(form.branches),
          posts: form.posts
            .slice(0, Number(form.expectedPostCount))
            .map((post) => post.trim())
            .filter(Boolean),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        if (data.fieldErrors && Object.keys(data.fieldErrors).length) {
          setFieldErrors(data.fieldErrors);
          toast.error(data.message || 'Please correct the highlighted fields.');
          return;
        }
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
      if (data.request.emailSent === false) {
        toast.warning(data.message || 'Request submitted, but the confirmation email could not be delivered.');
      } else {
        toast.success(data.message || 'Election request submitted.');
      }
    } catch (submitError) {
      const message = submitError.message || 'Unable to submit election request.';
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  if (request) {
    return (
      <Layout>
        <main className="relative min-h-screen overflow-hidden bg-muted/30 px-4 py-12 sm:px-6">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-primary/10 to-transparent" />
          <section className="relative mx-auto max-w-3xl overflow-hidden rounded-3xl border border-border bg-card shadow-xl shadow-black/5">
            <div className="bg-gradient-to-br from-emerald-500/10 via-card to-primary/5 p-7 sm:p-10">
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-8 w-8" />
              </span>
              <p className="mt-6 text-xs font-bold uppercase tracking-[0.2em] text-primary">
                Request submitted
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
                Your request is in review
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
                {request.message}
              </p>
            </div>

            <div className="grid gap-3 border-y border-border bg-background/70 p-5 sm:grid-cols-3 sm:p-6">
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs font-medium text-muted-foreground">Request reference</p>
                <p className="mt-1 break-all font-mono text-sm font-semibold">{request.reference}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs font-medium text-muted-foreground">Hosting package</p>
                <p className="mt-1 font-semibold">{request.packageName}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs font-medium text-muted-foreground">Quoted hosting price</p>
                <p className="mt-1 font-semibold">KES {request.amount.toLocaleString()}</p>
              </div>
            </div>

            <div className="grid gap-6 p-6 sm:p-8 md:grid-cols-2">
              <section className="space-y-3">
                <h2 className="flex items-center gap-2 font-semibold">
                  <ClipboardList className="h-4 w-4 text-primary" />
                  Election schedule
                </h2>
                <p className="text-sm text-muted-foreground">
                  Starts: {formatEastAfricaDateTime(form.electionStartAt)}
                </p>
                <p className="text-sm text-muted-foreground">
                  Ends: {formatEastAfricaDateTime(form.electionEndAt)}
                </p>
              </section>

              <section className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
                <h2 className="flex items-center gap-2 font-semibold">
                  <Mail className="h-4 w-4 text-primary" />
                  What happens next
                </h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {request.emailSent
                    ? `We sent a confirmation and private tracking link to ${form.organizerEmail}.`
                    : 'Email delivery failed. Save the private tracking token below to check your request.'}
                  {' '}After approval, account access details will be emailed and an SMS confirmation will be sent.
                </p>
                {!request.emailSent ? (
                  <p className="mt-3 break-all rounded-lg bg-background p-3 text-xs">
                    Private status token: <code>{request.accessToken}</code>
                  </p>
                ) : null}
              </section>
            </div>

            <div className="flex flex-col gap-3 border-t border-border bg-background/50 p-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
              <Link
                href={`/elections/request/status?id=${request.id}`}
                className="inline-flex items-center justify-center rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90"
              >
                Track request status
              </Link>
              <Link
                href="/elections/request"
                className="text-center text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                Submit another request
              </Link>
            </div>
          </section>
        </main>
      </Layout>
    );
  }

  return (
    <Layout>
      <main className="relative min-h-screen overflow-hidden bg-muted/30 px-4 py-10 sm:px-6 lg:py-14">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-gradient-to-b from-primary/10 via-primary/5 to-transparent" />
        <div className="relative mx-auto grid max-w-6xl gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:items-start">
          <aside className="rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 p-7 text-white shadow-xl shadow-blue-950/15 sm:p-9">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-blue-200">
              <ShieldCheck className="h-6 w-6" />
            </span>
            <p className="mt-8 text-xs font-bold uppercase tracking-[0.2em] text-blue-200">
              Election hosting
            </p>
            <h1 className="mt-3 text-3xl font-bold leading-tight sm:text-4xl">
              Request a secure election
            </h1>
            <p className="mt-4 text-sm leading-6 text-blue-100/80">
              Share your election requirements and get a package quote. The System Owner reviews every request before access is activated.
            </p>

            <div className="mt-8 space-y-4">
              {[
                ['01', 'Submit your requirements', 'Tell us about your organization, dates, branches and posts.'],
                ['02', 'Wait for review', 'We will notify you when the System Owner reviews your request.'],
                ['03', 'Get secure access', 'After approval, sign-in details are emailed and an SMS confirmation is sent.'],
              ].map(([number, title, description]) => (
                <div key={number} className="flex gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/20 text-xs font-bold text-blue-200">
                    {number}
                  </span>
                  <div>
                    <p className="text-sm font-semibold">{title}</p>
                    <p className="mt-1 text-xs leading-5 text-blue-100/70">{description}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-4">
              <div className="flex items-start gap-3">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-blue-200" />
                <p className="text-xs leading-5 text-blue-100/80">
                  Already have an account?{' '}
                  <Link
                    href="/login?next=/elections/request"
                    className="font-semibold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white"
                  >
                    Sign in
                  </Link>
                </p>
              </div>
            </div>
          </aside>

          <form
            onSubmit={submitRequest}
            className="space-y-6 rounded-3xl border border-border bg-card p-5 shadow-xl shadow-black/5 sm:p-8"
          >
            <header className="border-b border-border pb-5">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
                Hosting application
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
                Election details
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Complete the details below to submit your request for approval.
              </p>
            </header>

            {error ? (
              <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </p>
            ) : null}

            <section className="space-y-4">
              <h3 className="text-sm font-semibold">Organizer and organization</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">Organizer/contact name
                  <input {...fieldAttributes('organizerName')} required value={form.organizerName} onChange={(event) => setField('organizerName', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  {fieldError('organizerName')}
                </label>
                <label className="block text-sm font-medium">Organizer email
                  <input {...fieldAttributes('organizerEmail')} required type="email" value={form.organizerEmail} onChange={(event) => setField('organizerEmail', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  {fieldError('organizerEmail')}
                </label>
                <label className="block text-sm font-medium">Organizer phone
                  <input {...fieldAttributes('organizerPhone')} required type="tel" maxLength={32} value={form.organizerPhone} onChange={(event) => setField('organizerPhone', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  {fieldError('organizerPhone')}
                </label>
                <label className="block text-sm font-medium">Organization name
                  <input {...fieldAttributes('cooperativeName')} required value={form.cooperativeName} onChange={(event) => setField('cooperativeName', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  {fieldError('cooperativeName')}
                </label>
                <label className="block text-sm font-medium sm:col-span-2">Organization display name <span className="font-normal text-muted-foreground">(optional)</span>
                  <input value={form.organizerOrganization} onChange={(event) => setField('organizerOrganization', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                </label>
              </div>
            </section>

            <section className="space-y-4 border-t border-border pt-5">
              <h3 className="text-sm font-semibold">Election schedule and capacity</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">Election name/title
                  <input {...fieldAttributes('electionName')} required minLength={2} maxLength={120} value={form.electionName} onChange={(event) => setField('electionName', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  {fieldError('electionName')}
                </label>
                <label className="block text-sm font-medium">Election category/type
                  <select {...fieldAttributes('electionCategory')} required value={form.electionCategory} onChange={(event) => { setField('electionCategory', event.target.value); setField('packageId', ''); }} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15">
                    <option value="">Select category</option>
                    {categories.map((category) => <option key={category} value={category}>{category.replaceAll('-', ' ')}</option>)}
                  </select>
                  {fieldError('electionCategory')}
                </label>
                <label className="block text-sm font-medium">Start date and time (EAT, UTC+3)
                  <input {...fieldAttributes('electionStartAt')} required type="datetime-local" value={form.electionStartAt} onChange={(event) => setField('electionStartAt', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  {fieldError('electionStartAt')}
                </label>
                <label className="block text-sm font-medium">End date and time (EAT, UTC+3)
                  <input {...fieldAttributes('electionEndAt')} required type="datetime-local" min={form.electionStartAt || undefined} value={form.electionEndAt} onChange={(event) => setField('electionEndAt', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  {fieldError('electionEndAt')}
                </label>
                <label className="block text-sm font-medium">Expected candidates (total across posts)
                  <input {...fieldAttributes('expectedCandidateCount')} required type="number" min="1" value={form.expectedCandidateCount} onChange={(event) => setField('expectedCandidateCount', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  <span className="mt-1 block text-xs font-normal text-muted-foreground">
                    This estimate is separate from the number of posts below.
                  </span>
                  {fieldError('expectedCandidateCount')}
                </label>
                <label className="block text-sm font-medium">Expected voters
                  <input {...fieldAttributes('expectedVoterCount')} required type="number" min="1" value={form.expectedVoterCount} onChange={(event) => setField('expectedVoterCount', event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  {fieldError('expectedVoterCount')}
                </label>
              </div>
            </section>

            <section className="space-y-4 border-t border-border pt-5">
              <h3 className="text-sm font-semibold">Branches and voting posts</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">Branches <span className="font-normal text-muted-foreground">(optional; one per line)</span>
                  <textarea {...fieldAttributes('branches')} rows={4} value={form.branches} onChange={(event) => setField('branches', event.target.value)} className="mt-1.5 w-full resize-y rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  <span className="mt-1 block text-xs font-normal text-muted-foreground">
                    Leave this blank if the election does not use branches.
                  </span>
                  {fieldError('branches')}
                </label>
                <label className="block text-sm font-medium">Number of posts
                  <input {...fieldAttributes('expectedPostCount')} required type="number" min="1" max="100" value={form.expectedPostCount} onChange={(event) => setExpectedPostCount(event.target.value)} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  <span className="mt-1 block text-xs font-normal text-muted-foreground">
                    Choose how many positions voters will vote for, up to 100.
                  </span>
                  {fieldError('expectedPostCount')}
                </label>
              </div>
              <div className="space-y-3 rounded-2xl border border-border bg-background p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">Post names</h4>
                  <p aria-live="polite" className="text-xs font-medium text-muted-foreground">
                    {postInputCount
                      ? `${enteredPostCount} of ${postInputCount} entered · ${remainingPostCount} remaining`
                      : 'Enter the number of posts to create the name fields.'}
                  </p>
                </div>
                {postInputCount ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {Array.from({ length: postInputCount }, (_, index) => (
                      <label key={index} className="block text-sm font-medium">
                        Post {index + 1}
                        <input
                          {...fieldAttributes('posts')}
                          required
                          value={form.posts[index] || ''}
                          onChange={(event) => setPostName(index, event.target.value)}
                          placeholder={`Enter post ${index + 1} name`}
                          className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                        />
                      </label>
                    ))}
                  </div>
                ) : null}
                {fieldError('posts')}
              </div>
            </section>

            <section className="space-y-4 border-t border-border pt-5">
              <h3 className="text-sm font-semibold">Choose a hosting package</h3>
              <label className="block text-sm font-medium">Hosting package
                <select {...fieldAttributes('packageId')} required value={form.packageId} onChange={(event) => setField('packageId', event.target.value)} disabled={loadingPackages} className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15">
                  <option value="">{loadingPackages ? 'Loading packages…' : 'Select a package'}</option>
                  {matchingPackages.map((item) => (
                    <option key={item._id} value={item._id}>
                      {item.name} · up to {item.candidateLimit} candidates / {item.voterLimit} voters
                    </option>
                  ))}
                </select>
                {fieldError('packageId')}
              </label>
              {selectedPackage ? (
                <div className="grid gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:grid-cols-3">
                  <p className="text-sm text-muted-foreground">
                    Base price <strong className="mt-1 block text-foreground">KES {Number(selectedPackage.basePrice).toLocaleString()}</strong>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Candidate / voter rate <strong className="mt-1 block text-foreground">KES {Number(selectedPackage.candidateUnitPrice).toLocaleString()} / {Number(selectedPackage.voterUnitPrice).toLocaleString()}</strong>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Estimated total <strong className="mt-1 block text-lg text-primary">KES {Number(quotedAmount || 0).toLocaleString()}</strong>
                  </p>
                  <p className="text-xs text-muted-foreground sm:col-span-3">
                    This quote is fixed when you submit and will not change if package pricing changes later.
                  </p>
                </div>
              ) : null}
              {!loadingPackages && packages.length === 0 ? (
                <p className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">No hosting packages are currently available.</p>
              ) : null}
            </section>

            <div className="border-t border-border pt-5">
              <button
                type="submit"
                disabled={submitting || loadingPackages || !matchingPackages.length}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ClipboardList className="h-4 w-4" />
                {submitting ? 'Submitting request…' : 'Submit election request'}
              </button>
              <p className="mt-3 text-center text-xs text-muted-foreground">
                Your request is reviewed before election access is activated.
              </p>
            </div>
          </form>
        </div>
      </main>
    </Layout>
  );
}

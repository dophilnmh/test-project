'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Copy, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'react-toastify';
import { Navbar } from '@/components/layout/Navbar';
import ElectionEndTimeAdjustment from '@/components/admin/ElectionEndTimeAdjustment';
import BranchObserverDashboard from '@/components/organizer/BranchObserverDashboard';
import ElectionCard from '@/app/elections/election-card';
import ElectionOrganizerVerificationStatus from '@/components/organizer/ElectionOrganizerVerificationStatus';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import ElectionResultsPanel from './results-panel';
import {
  duplicatePostsMessage,
  findDuplicatePostNames,
} from '@/lib/elections';

const EMPTY_FORM = {
  electionName: '',
  cooperativeName: '',
  electionDate: '',
  electionStartAt: '',
  electionEndAt: '',
  electionSuperAdminName: '',
  electionSuperAdminEmail: '',
  electionSuperAdminUsername: '',
  electionSuperAdminPassword: '',
  branchesText: '',
  postsText: '',
};

function toForm(election) {
  const toLocalDateTime = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  };

  return {
    electionName: election.electionName || '',
    cooperativeName: election.cooperativeName || '',
    electionDate: election.electionDate
      ? new Date(election.electionDate).toISOString().slice(0, 10)
      : '',
    electionStartAt: toLocalDateTime(election.electionStartAt),
    electionEndAt: toLocalDateTime(election.electionEndAt),
    electionSuperAdminName: '',
    electionSuperAdminEmail: election.electionSuperAdminEmail || '',
    electionSuperAdminUsername: '',
    electionSuperAdminPassword: '',
    branchesText: (election.branches || []).join('\n'),
    postsText: (election.posts || [])
      .map(
        (post) =>
          `${post.name} | ${(post.candidates || [])
            .map((candidate) => candidate.name)
            .join(', ')}`
      )
      .join('\n'),
  };
}

function toPayload(form) {
  const lines = (value) =>
    value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

  return {
    electionName: form.electionName,
    cooperativeName: form.cooperativeName,
    electionDate: form.electionDate,
    electionStartAt: form.electionStartAt
      ? new Date(form.electionStartAt).toISOString()
      : '',
    electionEndAt: form.electionEndAt
      ? new Date(form.electionEndAt).toISOString()
      : '',
    electionSuperAdminName: form.electionSuperAdminName,
    electionSuperAdminEmail: form.electionSuperAdminEmail,
    electionSuperAdminUsername: form.electionSuperAdminUsername,
    electionSuperAdminPassword: form.electionSuperAdminPassword,
    branches: lines(form.branchesText),
    posts: lines(form.postsText).map((line) => {
      const [name, candidateText = ''] = line.split('|');
      return {
        name: name.trim(),
        candidates: candidateText
          .split(',')
          .map((candidate) => candidate.trim())
          .filter(Boolean),
      };
    }),
    voters: [],
  };
}

function postNamesFromText(value) {
  return value
    .split(/\r?\n/)
    .map((line) => ({ name: line.split('|')[0].trim() }))
    .filter((post) => post.name);
}

async function readResponse(response) {
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'The request could not be completed.');
  }
  return data;
}

export default function ElectionWorkspace({
  currentEmail,
  currentUserId,
  currentRole,
  branchName,
  isPlatformOwner,
  inAdmin = false,
  view = 'all',
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [elections, setElections] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [issuedCodes, setIssuedCodes] = useState({});
  const [issuedCredential, setIssuedCredential] = useState(null);
  const [editLoaded, setEditLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState('queue');
  const [electionSearch, setElectionSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const editId = searchParams.get('edit') || '';
  const showSetup = view !== 'list' && isPlatformOwner;
  const showElections = view !== 'setup';
  const canRequestElectionTimeExtension = [
    'election_superadmin',
    'organizer',
  ].includes(currentRole);
  const hasDashboardTabs =
    isPlatformOwner || canRequestElectionTimeExtension;
  const duplicatePosts = findDuplicatePostNames(
    postNamesFromText(form.postsText)
  );

  const loadElections = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/elections', { cache: 'no-store' });
      const data = await readResponse(response);
      setElections(data.elections || []);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load elections.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadElections();
  }, [loadElections]);

  useEffect(() => {
    const interval = window.setInterval(() => loadElections(false), 30_000);
    return () => window.clearInterval(interval);
  }, [loadElections]);

  useEffect(() => {
    if (!editId || loading || editLoaded || error) return;
    const election = elections.find(
      (item) => String(item._id) === String(editId)
    );
    if (!election) {
      setError('The election to edit could not be found.');
      setEditLoaded(true);
      return;
    }
    setForm(toForm(election));
    setEditingId(String(election._id));
    setEditLoaded(true);
  }, [editId, editLoaded, elections, error, loading]);

  const setField = (field, value) =>
    setForm((previous) => ({ ...previous, [field]: value }));

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId('');
  };

  const reportError = (message) => {
    setError(message);
    toast.error(message);
  };
  const reportSuccess = (message, warning = false) => {
    setFeedback(message);
    if (warning) toast.warning(message);
    else toast.success(message);
  };

  const saveElection = async () => {
    if (duplicatePosts.length) {
      reportError(duplicatePostsMessage(duplicatePosts));
      return;
    }
    setSaving(true);
    setError('');
    setFeedback('');
    setIssuedCredential(null);
    try {
      const response = await fetch(
        editingId ? `/api/elections/${editingId}` : '/api/elections',
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toPayload(form)),
        }
      );
      const data = await readResponse(response);
      if (editingId) {
        router.replace('/admin/elections/manage/create');
      }
      if (data.newAccountCreated) {
        setIssuedCredential({
          email: data.election.electionSuperAdminEmail,
          username: data.username,
          password: form.electionSuperAdminPassword,
          emailSent: data.emailSent,
        });
      }
      reportSuccess(data.message || 'Election setup saved.', data.emailSent === false);
      resetForm();
      await loadElections();
    } catch (saveError) {
      reportError(saveError.message || 'Unable to save election.');
    } finally {
      setSaving(false);
    }
  };

  const submitElection = async (electionId) => {
    setBusyId(electionId);
    setError('');
    setFeedback('');
    try {
      const response = await fetch(`/api/elections/${electionId}/submit`, {
        method: 'POST',
      });
      const data = await readResponse(response);
      reportSuccess(data.message || 'Election submitted.');
      await loadElections();
    } catch (submitError) {
      reportError(submitError.message || 'Unable to submit election.');
    } finally {
      setBusyId('');
    }
  };

  const approveElection = async (electionId) => {
    setBusyId(electionId);
    setError('');
    setFeedback('');
    try {
      const response = await fetch(`/api/elections/${electionId}/approve`, {
        method: 'POST',
      });
      const data = await readResponse(response);
      setIssuedCodes((previous) => ({
        ...previous,
        [electionId]: data.activationCode,
      }));
      reportSuccess(data.message || 'Election approved.', data.emailSent === false);
      await loadElections();
    } catch (approvalError) {
      reportError(approvalError.message || 'Unable to approve election.');
    } finally {
      setBusyId('');
    }
  };

  const rejectElection = async (electionId) => {
    const rejectionReason = window.prompt(
      'Explain what the creator needs to correct before resubmitting:'
    );
    if (!rejectionReason?.trim()) return;

    setBusyId(electionId);
    setError('');
    setFeedback('');
    try {
      const response = await fetch(`/api/elections/${electionId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rejectionReason }),
      });
      const data = await readResponse(response);
      reportSuccess(data.message || 'Election returned for changes.');
      await loadElections();
    } catch (rejectionError) {
      reportError(rejectionError.message || 'Unable to return election for changes.');
    } finally {
      setBusyId('');
    }
  };

  const copyText = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(`${label} copied. Share it securely.`);
    } catch {
      setError(`Unable to copy ${label.toLowerCase()}; select and copy it manually.`);
    }
  };

  const editElection = (election) => {
    router.push(
      `/admin/elections/manage/create?edit=${encodeURIComponent(election._id)}`
    );
  };

  const currentUser = {
    id: currentUserId,
    email: currentEmail,
    role: currentRole,
    electionId: currentRole === 'branch_admin' || currentRole === 'branch_observer'
      ? elections[0]?._id
      : '',
    branchName,
  };

  const pendingCount = elections.filter(
    (election) => election.status === 'pending_approval'
  ).length;
  const normalizedSearch = electionSearch.trim().toLowerCase();
  const visibleElections = elections.filter((election) => {
    const matchesStatus =
      statusFilter === 'all' || election.status === statusFilter;
    const matchesSearch =
      !normalizedSearch ||
      [
        election.electionName,
        election.cooperativeName,
        election.electionSuperAdminEmail,
      ].some((value) =>
        String(value || '').toLowerCase().includes(normalizedSearch)
      );
    return matchesStatus && matchesSearch;
  });

  if (currentRole === 'branch_observer') {
    return (
      <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
        <div className="mx-auto max-w-3xl">
          <Link href="/elections/dashboard" className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary">
            <ArrowLeft className="h-4 w-4" /> Back to NimblyPolls
          </Link>
          {error ? (
            <p role="alert" className="mb-4 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading branch progress...</p>
          ) : visibleElections.length ? (
            visibleElections.map((election) => (
              <BranchObserverDashboard
                key={election._id}
                electionId={election._id}
                branchName={branchName}
              />
            ))
          ) : (
            <p className="text-sm text-muted-foreground">
              No election is assigned to this branch observer account.
            </p>
          )}
        </div>
      </main>
    );
  }

  return (
    <>
      {!inAdmin ? <Navbar /> : null}
      <main className={`min-h-screen bg-background px-4 pb-12 text-foreground sm:px-6 lg:px-10 ${inAdmin ? 'pt-4' : 'pt-24'}`}>
        <div className="mx-auto max-w-6xl space-y-8">
          <header className="rounded-3xl border border-border bg-gradient-to-br from-card via-card to-primary/5 p-6 shadow-sm sm:p-8">
            <Link
              href={showSetup ? '/admin/elections/manage' : '/elections/dashboard'}
              className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"
            >
              <ArrowLeft className="h-4 w-4" />
              {showSetup ? 'Back to election workspace' : 'Back to NimblyPolls'}
            </Link>
            <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
                  Secure election governance
                </p>
                <h1 className="mt-2 text-3xl font-bold sm:text-4xl">
                  {showSetup
                    ? editingId
                      ? 'Edit Election'
                      : 'Create Election'
                    : 'Election Management System'}
                </h1>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">
                  {showSetup
                    ? 'Set up the election, assign its Election Super Admin, and configure branches and posts.'
                    : 'Review election requests, manage election setup, and run secret ballots with results locked until close.'}
                </p>
              </div>
              <button
                type="button"
                onClick={loadElections}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted"
              >
                <RefreshCw className="h-4 w-4" />
                Refresh
              </button>
              {['election_superadmin', 'organizer'].includes(currentRole) ? (
                <Dialog>
                  <DialogTrigger asChild>
                    <button id="election-organizer-verification" type="button" className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted">
                      Account verification
                    </button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Account verification</DialogTitle>
                      <DialogDescription>Review your election organizer verification status.</DialogDescription>
                    </DialogHeader>
                    <ElectionOrganizerVerificationStatus />
                  </DialogContent>
                </Dialog>
              ) : null}
              {isPlatformOwner ? (
                <Link
                  href="/admin/elections"
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted"
                >
                  Hosting administration
                </Link>
              ) : null}
              {isPlatformOwner && showElections ? (
                  <Link
                    href="/admin/elections/manage/create"
                    className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                  >
                    <Plus className="h-4 w-4" />
                    Create election
                  </Link>
              ) : null}
            </div>
          </header>

          {feedback ? (
            <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
              {feedback}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          {issuedCredential ? (
            <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5">
              <h2 className="font-bold">Election Super Admin account created</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {issuedCredential.emailSent
                  ? 'The login details were sent to the account email.'
                  : 'The email could not be delivered. Share these details securely and ask the recipient to change the password after signing in.'}
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <p className="rounded-lg bg-background p-3 text-sm">
                  Email: <strong>{issuedCredential.email}</strong>
                </p>
                <p className="rounded-lg bg-background p-3 text-sm">
                  Username: <strong>{issuedCredential.username}</strong>
                </p>
                <p className="flex items-center justify-between gap-2 rounded-lg bg-background p-3 text-sm">
                  Password: <code className="break-all">{issuedCredential.password}</code>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(issuedCredential.password, 'Temporary password')
                    }
                    aria-label="Copy temporary password"
                    className="shrink-0 rounded border border-border p-1.5"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </p>
              </div>
            </section>
          ) : null}

          <div
            className={
              showSetup && showElections
                ? 'grid gap-8 xl:grid-cols-[minmax(0,1.1fr)_minmax(20rem,0.9fr)]'
                : 'space-y-8'
            }
          >
            {showSetup ? (
              <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold">
                      {editingId ? 'Edit election setup' : 'Create an election'}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      The Platform Owner creates the election; it remains a draft
                      until fully configured and submitted.
                    </p>
                  </div>
                  {editingId ? (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="text-sm text-muted-foreground hover:text-foreground"
                    >
                      Cancel edit
                    </button>
                  ) : null}
                </div>

                <div className="mt-6 grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-medium">
                    Election name
                    <input
                      required
                      value={form.electionName}
                      onChange={(event) => setField('electionName', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                      placeholder="Annual leadership election"
                    />
                  </label>
                  <label className="text-sm font-medium">
                    SACCO / cooperative name
                    <input
                      required
                      value={form.cooperativeName}
                      onChange={(event) => setField('cooperativeName', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                      placeholder="Cooperative name"
                    />
                  </label>
                  <label className="text-sm font-medium">
                    Election date
                    <input
                      required
                      type="date"
                      value={form.electionDate}
                      onChange={(event) => setField('electionDate', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                    />
                  </label>
                  <label className="text-sm font-medium">
                    Election start date and time
                    <input
                      type="datetime-local"
                      value={form.electionStartAt}
                      onChange={(event) => {
                        const value = event.target.value;
                        setField('electionStartAt', value);
                        if (value) setField('electionDate', value.slice(0, 10));
                      }}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                    />
                  </label>
                  <label className="text-sm font-medium">
                    Election end date and time
                    <input
                      type="datetime-local"
                      min={form.electionStartAt || undefined}
                      value={form.electionEndAt}
                      onChange={(event) => setField('electionEndAt', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                    />
                  </label>
                  <label className="text-sm font-medium">
                    Election Super Admin name
                    <input
                      value={form.electionSuperAdminName}
                      onChange={(event) => setField('electionSuperAdminName', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                      placeholder="Required when creating a new account"
                    />
                  </label>
                  <label className="text-sm font-medium sm:col-span-2">
                    Election Super Admin email
                    <input
                      required
                      type="email"
                      value={form.electionSuperAdminEmail}
                      onChange={(event) => setField('electionSuperAdminEmail', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                      placeholder="Existing member email or a new account email"
                    />
                    <span className="mt-1 block text-xs font-normal text-muted-foreground">
                      Existing Platform Owner/admin accounts cannot be assigned.
                      {editingId
                        ? ' The assigned account cannot be changed after creation.'
                        : ' For a new account, set a username and password below; the login details will be emailed to this address.'}
                    </span>
                  </label>
                  {!editingId ? <label className="text-sm font-medium">
                    New account username
                    <input
                      autoComplete="off"
                      value={form.electionSuperAdminUsername}
                      onChange={(event) => setField('electionSuperAdminUsername', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                      placeholder="Required for a new account"
                    />
                  </label> : null}
                  {!editingId ? <label className="text-sm font-medium">
                    New account password
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={form.electionSuperAdminPassword}
                      onChange={(event) => setField('electionSuperAdminPassword', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                      placeholder="At least 12 characters"
                    />
                  </label> : null}
                </div>

                <div className="mt-5 space-y-4">
                  <label className="block text-sm font-medium">
                    Branches <span className="font-normal text-muted-foreground">— one per line; workbook branches are detected automatically too</span>
                    <textarea
                      rows={3}
                      value={form.branchesText}
                      onChange={(event) => setField('branchesText', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                      placeholder={'Nairobi\nMombasa'}
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Posts and candidates <span className="font-normal text-muted-foreground">— one post per line: Post name | Candidate One, Candidate Two</span>
                    <textarea
                      rows={5}
                      value={form.postsText}
                      onChange={(event) => setField('postsText', event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal"
                      placeholder={'Chairperson | Candidate A, Candidate B\nTreasurer | Candidate C, Candidate D'}
                    />
                    {duplicatePosts.length ? (
                      <span role="alert" className="mt-2 block text-sm font-normal text-destructive">
                        {duplicatePostsMessage(duplicatePosts)}
                      </span>
                    ) : null}
                  </label>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={saving || duplicatePosts.length > 0}
                    onClick={saveElection}
                    className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                  >
                    <Plus className="h-4 w-4" />
                    {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create election'}
                  </button>
                  <span className="text-xs text-muted-foreground">
                    Creating or saving does not submit or activate the election.
                  </span>
                </div>
              </section>
            ) : null}

            {showElections ? (
              <div className="space-y-5">
                {hasDashboardTabs ? (
                  <div
                    role="tablist"
                    aria-label={
                      isPlatformOwner
                        ? 'Election management views'
                        : 'Election organizer workspace views'
                    }
                    className="flex flex-wrap gap-2 rounded-2xl border border-border bg-muted/40 p-2"
                  >
                    <button
                      type="button"
                      role="tab"
                      id="election-queue-tab"
                      aria-selected={activeTab === 'queue'}
                      aria-controls="election-queue-panel"
                      onClick={() => setActiveTab('queue')}
                      className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                        activeTab === 'queue'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {isPlatformOwner ? 'All elections' : 'Your elections'}
                      <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                        {elections.length}
                      </span>
                    </button>
                    {isPlatformOwner ? (
                      <button
                        type="button"
                        role="tab"
                        id="election-results-tab"
                        aria-selected={activeTab === 'results'}
                        aria-controls="election-results-panel"
                        onClick={() => setActiveTab('results')}
                        className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                          activeTab === 'results'
                            ? 'bg-card text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Results visualization
                      </button>
                    ) : null}
                    {canRequestElectionTimeExtension ? (
                      <button
                        type="button"
                        role="tab"
                        id="election-time-extension-tab"
                        aria-selected={activeTab === 'timeExtensions'}
                        aria-controls="election-time-extension-panel"
                        onClick={() => setActiveTab('timeExtensions')}
                        className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                          activeTab === 'timeExtensions'
                            ? 'bg-card text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Request Election Time Extension
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {isPlatformOwner && activeTab === 'results' ? (
                  <div
                    id="election-results-panel"
                    role="tabpanel"
                    aria-labelledby="election-results-tab"
                    tabIndex={0}
                  >
                    <ElectionResultsPanel elections={elections} />
                  </div>
                ) : canRequestElectionTimeExtension &&
                  activeTab === 'timeExtensions' ? (
                  <section
                    id="election-time-extension-panel"
                    role="tabpanel"
                    aria-labelledby="election-time-extension-tab"
                    tabIndex={0}
                    className="space-y-4"
                  >
                    <div>
                      <h2 className="text-xl font-semibold">
                        Request Election Time Extension
                      </h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Request additional minutes or hours with a reason. The
                        Super Admin alone approves or declines requests and
                        changes an eligible election schedule.
                      </p>
                      <ol className="mt-2 list-inside list-decimal space-y-1 text-sm text-muted-foreground">
                        <li>Your submission is tracked as Pending until reviewed.</li>
                        <li>
                          The Super Admin checks eligibility and sets the final
                          end date and time, or declines with a note.
                        </li>
                        <li>
                          You receive the decision by email; request history
                          records the status and any approved schedule.
                        </li>
                      </ol>
                    </div>
                    {elections.filter(
                      (election) =>
                        election.status === 'activated' ||
                        election.endTimeAdjustmentRequests?.length
                    ).length ? (
                      elections
                        .filter(
                          (election) =>
                            election.status === 'activated' ||
                            election.endTimeAdjustmentRequests?.length
                        )
                        .map((election) => (
                          <ElectionEndTimeAdjustment
                            key={election._id}
                            election={election}
                            onRequested={loadElections}
                          />
                        ))
                    ) : (
                      <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                        No elections are available for time-extension requests.
                      </p>
                    )}
                  </section>
                ) : (
                  <section
                    id={hasDashboardTabs ? 'election-queue-panel' : undefined}
                    role={hasDashboardTabs ? 'tabpanel' : undefined}
                    aria-labelledby={
                      hasDashboardTabs ? 'election-queue-tab' : undefined
                    }
                    tabIndex={hasDashboardTabs ? 0 : undefined}
                    className="space-y-4"
                  >
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">
                    {isPlatformOwner ? 'All created elections' : 'Your election workspace'}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {isPlatformOwner
                      ? `${elections.length} total · ${pendingCount} pending Platform Owner review. Elections awaiting activation can be deleted after email OTP confirmation; ended elections can be permanently deleted by a Super Admin after OTP confirmation.`
                      : 'Only elections assigned to your account are shown'}
                  </p>
                </div>
                {isPlatformOwner ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Platform Owner
                  </span>
                ) : null}
              </div>

              {isPlatformOwner ? (
                <div className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-end">
                  <label className="block text-sm font-medium">
                    Search elections
                    <input
                      type="search"
                      value={electionSearch}
                      onChange={(event) => setElectionSearch(event.target.value)}
                      placeholder="Name, cooperative, or election admin"
                      className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-normal"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Status
                    <select
                      value={statusFilter}
                      onChange={(event) => setStatusFilter(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-normal"
                    >
                      <option value="all">All statuses</option>
                      <option value="draft">Draft</option>
                      <option value="pending_approval">Pending approval</option>
                      <option value="approved">Approved</option>
                      <option value="rejected">Rejected</option>
                      <option value="activated">Activated</option>
                      <option value="completed">Completed</option>
                    </select>
                  </label>
                  <p className="text-sm text-muted-foreground">
                    Showing {visibleElections.length} of {elections.length}
                  </p>
                </div>
              ) : null}

              {loading ? (
                <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
                  Loading elections…
                </div>
              ) : elections.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-card/60 p-6 text-sm text-muted-foreground">
                  No elections are available for this account yet.
                </div>
              ) : visibleElections.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-card/60 p-6 text-sm text-muted-foreground">
                  No elections match the selected search and status.
                </div>
              ) : (
                visibleElections.map((election) => (
                  currentRole === 'branch_observer' ? (
                    <BranchObserverDashboard
                      key={election._id}
                      electionId={election._id}
                      branchName={branchName}
                    />
                  ) : (
                    <ElectionCard
                      key={election._id}
                      election={election}
                      currentUser={currentUser}
                      isPlatformOwner={isPlatformOwner}
                      issuedCode={issuedCodes[election._id]}
                      onApprove={approveElection}
                      onReject={rejectElection}
                      onSubmit={submitElection}
                      onRefresh={() => loadElections(false)}
                      onEdit={editElection}
                    />
                  )
                ))
              )}
                  </section>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </main>
    </>
  );
}

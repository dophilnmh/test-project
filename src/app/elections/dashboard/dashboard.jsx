'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, BarChart3, CheckCircle2, ClipboardList, RefreshCw, Users, Vote } from 'lucide-react';
import ElectionEndTimeAdjustment from '@/components/admin/ElectionEndTimeAdjustment';
import ElectionDisputeWorkflow from '@/components/organizer/ElectionDisputeWorkflow';
import { formatEastAfricaDateTime } from '@/lib/dateTime';
import ElectionLiveDisplayLink from '@/components/admin/ElectionLiveDisplayLink';

function Metric({ icon: Icon, label, value, detail }) {
  return (
    <article className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <span className="rounded-xl bg-primary/10 p-2 text-primary"><Icon className="h-5 w-5" /></span>
      </div>
      <p className="mt-3 text-3xl font-bold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </article>
  );
}

function ProgressRow({ label, value, total, color = 'bg-primary' }) {
  const percentage = total ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="mb-1.5 flex justify-between gap-3 text-sm">
        <span>{label}</span>
        <span className="font-semibold">{value} <span className="font-normal text-muted-foreground">/ {total}</span></span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

export default function ElectionManagerDashboard({ role }) {
  const [elections, setElections] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [turnout, setTurnout] = useState(null);
  const [loading, setLoading] = useState(true);
  const [turnoutLoading, setTurnoutLoading] = useState(false);
  const [error, setError] = useState('');
  const [turnoutError, setTurnoutError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [dashboardTab, setDashboardTab] = useState('overview');
  const [notifications, setNotifications] = useState([]);
  const [notificationError, setNotificationError] = useState('');
  const selected = elections.find((election) => String(election._id) === selectedId) || elections[0];
  const electionId = selected ? String(selected._id) : '';
  const branchScoped = ['branch_admin', 'branch_observer'].includes(role);
  const managementUrl = role === 'superadmin' ? '/admin/elections/manage' : '/elections';

  const loadElections = useCallback(async () => {
    setError('');
    try {
      const response = await fetch('/api/elections', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load elections.');
      setElections(data.elections || []);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load elections.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadElections();
    const timer = window.setInterval(() => {
      loadElections();
      setRefreshVersion((version) => version + 1);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadElections]);

  useEffect(() => {
    if (role !== 'superadmin') return undefined;
    async function loadNotifications() {
      try {
        const response = await fetch('/api/elections/dispute-notifications', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load dispute notifications.');
        setNotifications(data.notifications);
        setNotificationError('');
      } catch (loadError) {
        setNotificationError(loadError.message);
      }
    }
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 10_000);
    return () => window.clearInterval(timer);
  }, [role]);

  useEffect(() => {
    if (!electionId) return undefined;
    const controller = new AbortController();
    setTurnout(null);
    setTurnoutError('');
    setTurnoutLoading(true);
    async function loadTurnout() {
      try {
        const response = await fetch(`/api/elections/${encodeURIComponent(electionId)}/turnout`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load turnout.');
        setTurnout(data.turnout);
      } catch (loadError) {
        if (!controller.signal.aborted) setTurnoutError(loadError.message || 'Unable to load turnout.');
      } finally {
        if (!controller.signal.aborted) setTurnoutLoading(false);
      }
    }
    loadTurnout();
    return () => controller.abort();
  }, [electionId, refreshVersion]);

  const applications = selected?.candidateApplications || [];
  const approved = applications.filter((application) => application.status === 'approved').length;
  const pending = applications.filter((application) => application.status === 'pending').length;
  const rejected = applications.filter((application) => application.status === 'rejected').length;

  return (
    <main className={`min-h-screen bg-background px-4 pb-10 text-foreground sm:px-6 lg:px-8 ${['superadmin', 'election_superadmin', 'branch_admin', 'branch_observer'].includes(role) ? 'pt-4' : 'pt-24'}`}>
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">NimblyPolls / Overview</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Election manager dashboard</h1>
            <p className="mt-1 text-sm text-muted-foreground">A snapshot of your elections, participation and candidate applications.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { loadElections(); setRefreshVersion((version) => version + 1); }} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold hover:bg-muted">
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
            <Link href={managementUrl} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
              Manage elections <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </header>

        {['superadmin', 'election_superadmin', 'organizer', 'branch_admin', 'branch_observer'].includes(role) ? (
          <nav aria-label="Dashboard sections" className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setDashboardTab('overview')} aria-pressed={dashboardTab === 'overview'} className="rounded-lg border border-border px-3 py-2 text-sm">Overview</button>
            <button type="button" onClick={() => setDashboardTab('disputes')} aria-pressed={dashboardTab === 'disputes'} className="rounded-lg border border-border px-3 py-2 text-sm">Disputes</button>
            {['superadmin', 'election_superadmin', 'organizer', 'branch_admin'].includes(role) ? (
              <button type="button" onClick={() => setDashboardTab('display')} aria-pressed={dashboardTab === 'display'} className="rounded-lg border border-border px-3 py-2 text-sm">Big Screen View</button>
            ) : null}
            {['election_superadmin', 'organizer'].includes(role) ? (
              <button type="button" onClick={() => setDashboardTab('extension')} aria-pressed={dashboardTab === 'extension'} className="rounded-lg border border-border px-3 py-2 text-sm">Request Time Extension</button>
            ) : null}
          </nav>
        ) : null}

        {role === 'superadmin' ? (
          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="font-bold">Dispute Notifications</h2>
            {notificationError ? <p role="alert" className="mt-2 text-sm text-destructive">{notificationError}</p> : null}
            {notifications.length ? (
              <ul className="mt-2 space-y-2">
                {notifications.map((item) => (
                  <li key={item.id}>
                    <button type="button" className="text-left text-sm text-primary hover:underline" onClick={() => { setSelectedId(String(item.electionId)); setDashboardTab('disputes'); }}>
                      Dispute sent - From: Election Organiser - {item.electionName} - {new Date(item.forwardedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </button>
                  </li>
                ))}
              </ul>
            ) : !notificationError ? <p className="mt-2 text-sm text-muted-foreground">No dispute notifications.</p> : null}
          </section>
        ) : null}

        {error ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{error}</p> : null}
        {loading ? (
          <p role="status" className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Loading your elections...</p>
        ) : !elections.length && !error ? (
          <section className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
            <Vote className="mx-auto h-8 w-8 text-primary" />
            <h2 className="mt-3 font-semibold">No elections available</h2>
            <p className="mt-1 text-sm text-muted-foreground">Elections assigned to your account will appear here.</p>
          </section>
        ) : elections.length && dashboardTab === 'display' ? (
          <div className="space-y-4">
            <label className="block max-w-xs text-sm font-medium">Choose election
              <select value={electionId} onChange={(event) => setSelectedId(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2">
                {elections.map((election) => <option key={election._id} value={String(election._id)}>{election.electionName}</option>)}
              </select>
            </label>
            <ElectionLiveDisplayLink key={electionId} election={selected} />
          </div>
        ) : elections.length && dashboardTab === 'disputes' ? (
          <div className="space-y-4">
            <label className="block max-w-xs text-sm font-medium">Choose election
              <select value={electionId} onChange={(event) => setSelectedId(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2">
                {elections.map((election) => <option key={election._id} value={String(election._id)}>{election.electionName}</option>)}
              </select>
            </label>
            <ElectionDisputeWorkflow key={electionId} election={selected} role={role} />
          </div>
        ) : elections.length && dashboardTab === 'extension' ? (
          <div className="space-y-4">
            {elections.map((election) => (
              <ElectionEndTimeAdjustment key={election._id} election={election} onRequested={loadElections} />
            ))}
          </div>
        ) : elections.length ? (
          <>
            <section className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">Selected election</p>
                <h2 className="mt-1 text-xl font-bold">{selected.electionName}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{selected.cooperativeName} · {String(selected.lifecycleStatus || selected.status || 'draft').replaceAll('_', ' ')}</p>
                {selected.electionEndAt ? (
                  <p className="mt-1 text-sm text-muted-foreground">Ends: {formatEastAfricaDateTime(selected.electionEndAt)} · refreshes every 30 seconds</p>
                ) : null}
              </div>
              <label className="w-full text-sm font-medium sm:max-w-xs">
                Choose election
                <select value={electionId} onChange={(event) => setSelectedId(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2">
                  {elections.map((election) => <option key={election._id} value={String(election._id)}>{election.electionName}</option>)}
                </select>
              </label>
            </section>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Metric icon={ClipboardList} label="Your elections" value={elections.length} detail="Available to your account" />
              <Metric icon={Users} label={branchScoped ? 'Branch voters' : 'Registered voters'} value={turnout ? turnout.totalVoters.toLocaleString() : '—'} detail="Selected election" />
              <Metric icon={Vote} label="Votes submitted" value={turnout ? turnout.voted.toLocaleString() : '—'} detail={branchScoped ? 'Your branch' : 'Selected election'} />
              <Metric icon={CheckCircle2} label="Candidate applications" value={applications.length} detail={branchScoped ? 'Your branch' : 'Selected election'} />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                <div className="flex items-center gap-3"><span className="rounded-xl bg-primary/10 p-2 text-primary"><BarChart3 className="h-5 w-5" /></span><div><h2 className="font-bold">Voter participation</h2><p className="text-xs text-muted-foreground">{branchScoped ? 'Your branch' : 'Selected election'} · updated every 30 seconds</p></div></div>
                {turnoutError ? <p role="alert" className="mt-5 text-sm text-destructive">{turnoutError}</p> : turnoutLoading || !turnout ? <p className="mt-5 text-sm text-muted-foreground">Loading turnout...</p> : (
                  <div className="mt-5 space-y-4">
                    <p className="text-3xl font-bold">{turnout.percentage}% <span className="text-sm font-normal text-muted-foreground">turnout</span></p>
                    <ProgressRow label="Voted" value={turnout.voted} total={turnout.totalVoters} />
                    <ProgressRow label="Not yet voted" value={turnout.notVoted} total={turnout.totalVoters} color="bg-slate-400" />
                    <p className="text-xs text-muted-foreground">Participation counts voters who have submitted a ballot, not votes for individual candidates.</p>
                  </div>
                )}
              </section>
              <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                <div className="flex items-center gap-3"><span className="rounded-xl bg-primary/10 p-2 text-primary"><Users className="h-5 w-5" /></span><div><h2 className="font-bold">Candidate applications</h2><p className="text-xs text-muted-foreground">Application review status</p></div></div>
                {applications.length ? (
                  <div className="mt-6 space-y-4">
                    <ProgressRow label="Approved" value={approved} total={applications.length} color="bg-emerald-500" />
                    <ProgressRow label="Pending" value={pending} total={applications.length} color="bg-amber-500" />
                    <ProgressRow label="Rejected" value={rejected} total={applications.length} color="bg-rose-500" />
                  </div>
                ) : <p className="mt-6 text-sm text-muted-foreground">No candidate applications have been submitted.</p>}
              </section>
            </div>
            <p className="text-xs text-muted-foreground">Official results remain subject to election closure and hosting payment rules. Open the election workspace for actions and reports.</p>
          </>
        ) : null}
      </div>
    </main>
  );
}

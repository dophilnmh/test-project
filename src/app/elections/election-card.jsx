'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import ElectionDeleteAction from '@/components/admin/ElectionDeleteAction';
import ElectionDisputePanel from '@/components/organizer/ElectionDisputePanel';
import ElectionVoterDirectory from '@/components/admin/ElectionVoterDirectory';
import ElectionVoterRegisterReview from '@/components/admin/ElectionVoterRegisterReview';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  canManageElection,
  canReviewCandidateApplication,
  duplicatePostsMessage,
  findDuplicatePostNames,
  isBranchUser,
  isElectionSuperAdmin,
} from '@/lib/elections';
import { isElectionEnded } from '@/lib/electionEndTime';
import { formatEastAfricaDateTime } from '@/lib/dateTime';

async function getData(response) {
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'The request could not be completed.');
  }
  return data;
}

async function downloadFile(url) {
  const response = await fetch(url);
  if (!response.ok) {
    const data = await response.json();
    throw new Error(data.message || 'Unable to download the file.');
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = response.headers
    .get('content-disposition')
    ?.match(/filename="([^"]+)"/)?.[1] || 'election-export.xlsx';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function statusLabel(status) {
  return String(status || 'draft').replaceAll('_', ' ').toUpperCase();
}

export default function ElectionCard({
  election,
  currentUser,
  isPlatformOwner,
  issuedCode,
  onApprove,
  onReject,
  onSubmit,
  onRefresh,
  onEdit,
}) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [activationCode, setActivationCode] = useState('');
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [closeCodeSent, setCloseCodeSent] = useState(false);
  const [closeEmail, setCloseEmail] = useState(currentUser.email || '');
  const [closeCode, setCloseCode] = useState('');
  const [closeConfirmation, setCloseConfirmation] = useState('');
  const [uploading, setUploading] = useState(false);
  const [downloadingVoterTemplate, setDownloadingVoterTemplate] = useState(false);
  const [turnout, setTurnout] = useState(null);
  const [results, setResults] = useState(null);
  const [reportVersions, setReportVersions] = useState([]);
  const [ballots, setBallots] = useState([]);
  const [auditEntries, setAuditEntries] = useState([]);
  const [auditIntegrity, setAuditIntegrity] = useState(null);
  const [auditVisible, setAuditVisible] = useState(false);
  const [postEditorOpen, setPostEditorOpen] = useState(false);
  const [postsText, setPostsText] = useState('');
  const [boothMembershipId, setBoothMembershipId] = useState('');
  const [boothFullName, setBoothFullName] = useState('');
  const [boothClassName, setBoothClassName] = useState('');
  const [boothAccess, setBoothAccess] = useState(null);
  const [siteOrigin, setSiteOrigin] = useState('');
  const [cardTab, setCardTab] = useState('overview');

  useEffect(() => {
    setSiteOrigin(window.location.origin);
  }, []);

  const branchUser = isBranchUser(currentUser);
  const branchAdmin = currentUser.role === 'branch_admin';
  const electionSuperAdmin = isElectionSuperAdmin(currentUser, election);
  const manager = canManageElection(currentUser, election);
  const canViewAudit =
    isPlatformOwner ||
    (electionSuperAdmin && election.votingStatus === 'closed');
  const active = election.status === 'activated';
  const canActivate =
    election.status === 'approved' &&
    electionSuperAdmin &&
    currentUser.role !== 'branch_admin' &&
    currentUser.role !== 'branch_observer';

  useEffect(() => {
    if (branchUser || (manager && active)) loadTurnout();
    // Load branch-scoped data for branch accounts and turnout for active managers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchUser, manager, active, election._id]);

  useEffect(() => {
    if (election.votingStatus === 'open') {
      setResults(null);
      setBallots([]);
    }
  }, [election.votingStatus]);

  useEffect(() => {
    if (
      active &&
      election.votingStatus === 'closed' &&
      (!election.packageSnapshot?.packageId ||
        election.paymentStatus === 'paid' ||
        isPlatformOwner)
    ) {
      loadReportVersions();
    } else {
      setReportVersions([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    active,
    election.votingStatus,
    election.paymentStatus,
    election.packageSnapshot?.packageId,
    isPlatformOwner,
    election._id,
  ]);

  useEffect(() => {
    if (!boothAccess?.expiresAt) return undefined;
    const timeout = window.setTimeout(
      () => setBoothAccess(null),
      Math.max(0, new Date(boothAccess.expiresAt).getTime() - Date.now())
    );
    return () => window.clearTimeout(timeout);
  }, [boothAccess]);

  const showError = (nextError) => {
    setError(nextError);
    setMessage('');
  };

  async function loadTurnout() {
    try {
      const data = await getData(
        await fetch(`/api/elections/${election._id}/turnout`, {
          cache: 'no-store',
        })
      );
      setTurnout(data.turnout);
    } catch (loadError) {
      showError(loadError.message || 'Unable to load turnout.');
    }
  }

  async function loadResults() {
    const data = await getData(
      await fetch(`/api/elections/${election._id}/results`, {
        cache: 'no-store',
      })
    );
    setResults(data);
    return data;
  }

  async function loadBallots() {
    const data = await getData(
      await fetch(`/api/elections/${election._id}/votes`, {
        cache: 'no-store',
      })
    );
    setBallots(data.ballots || []);
  }

  async function loadAuditEntries() {
    const data = await getData(
      await fetch(`/api/elections/${election._id}/audit?format=json`, {
        cache: 'no-store',
      })
    );
    setAuditEntries(data.entries || []);
    setAuditIntegrity(data.integrity || null);
  }

  async function toggleAuditLog() {
    if (auditVisible) {
      setAuditVisible(false);
      return;
    }
    try {
      await loadAuditEntries();
      setAuditVisible(true);
      setCardTab('activity');
    } catch (loadError) {
      showError(loadError.message || 'Unable to load audit log.');
    }
  }

  async function loadReportVersions() {
    try {
      const data = await getData(
        await fetch(
          `/api/elections/${election._id}/reports?versions=1`,
          { cache: 'no-store' }
        )
      );
      setReportVersions(data.versions || []);
    } catch (loadError) {
      showError(loadError.message || 'Unable to load report versions.');
    }
  }

  async function perform(action, request) {
    setBusy(action);
    setError('');
    setMessage('');
    try {
      const data = await request();
      if (data?.message) setMessage(data.message);
      await onRefresh();
      return data;
    } catch (actionError) {
      showError(actionError.message || 'Action failed.');
      return null;
    } finally {
      setBusy('');
    }
  }

  async function reviewCandidateApplication(application, status) {
    await perform(`candidate-${application._id}`, async () =>
      getData(
        await fetch(`/api/elections/${election._id}/candidate-applications`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            applicationId: application._id,
            status,
          }),
        })
      )
    );
  }

  async function updateVotingStatus(action) {
    if (action === 'close') {
      setCloseEmail(currentUser.email || '');
      setCloseCode('');
      setCloseConfirmation('');
      setCloseCodeSent(false);
      setCloseDialogOpen(true);
      return;
    }
    if (action === 'open') {
      setResults(null);
      setBallots([]);
    }
    await perform('control', async () =>
      getData(
        await fetch(`/api/elections/${election._id}/control`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        })
      )
    );
  }

  async function changePhysicalVoting(enabled) {
    const data = await perform('physical-voting', async () =>
      getData(
        await fetch(`/api/elections/${election._id}/physical-voting`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled }),
        })
      )
    );
    if (data) setBoothAccess(null);
  }

  async function authorizeBoothVoter(event) {
    event.preventDefault();
    const data = await perform('booth-authorize', async () =>
      getData(
        await fetch(`/api/elections/${election._id}/booth`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            membershipId: boothMembershipId,
            fullName: boothFullName,
            className: boothClassName,
          }),
        })
      )
    );
    if (data) {
      setBoothAccess(data);
      setBoothMembershipId('');
      setBoothFullName('');
      setBoothClassName('');
    }
  }

  async function requestCloseCode() {
    const data = await perform('close-code', async () =>
      getData(
        await fetch(`/api/elections/${election._id}/control`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'request_close', email: closeEmail }),
        })
      )
    );
    if (data) setCloseCodeSent(true);
  }

  async function confirmElectionClose() {
    const data = await perform('close-election', async () =>
      getData(
        await fetch(`/api/elections/${election._id}/control`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'close',
            email: closeEmail,
            code: closeCode,
            confirmation: closeConfirmation,
          }),
        })
      )
    );
    if (data) {
      setCloseDialogOpen(false);
      setCloseCodeSent(false);
      setCloseCode('');
      setCloseConfirmation('');
    }
  }

  async function importWorkbook(file) {
    if (!file) return;
    setUploading(true);
    setError('');
    setMessage('');
    const formData = new FormData();
    formData.append('file', file);
    try {
      const data = await getData(
        await fetch(`/api/elections/${election._id}/voters/import`, {
          method: 'POST',
          body: formData,
        })
      );
      setMessage(data.message);
      await onRefresh();
      await loadTurnout();
    } catch (uploadError) {
      showError(uploadError.message || 'Unable to import workbook.');
    } finally {
      setUploading(false);
    }
  }

  async function downloadVoterTemplate() {
    setDownloadingVoterTemplate(true);
    try {
      await downloadFile(`/api/elections/${election._id}/voters/template`);
    } catch (downloadError) {
      showError(downloadError.message || 'Unable to download the voter template.');
    } finally {
      setDownloadingVoterTemplate(false);
    }
  }

  async function savePosts() {
    const lines = postsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const posts = lines.map((line) => {
      const [name, candidateText = ''] = line.split('|');
      return {
        name: name.trim(),
        candidates: candidateText
          .split(',')
          .map((candidate) => candidate.trim())
          .filter(Boolean),
      };
    });
    const duplicatePostNames = findDuplicatePostNames(posts);
    if (duplicatePostNames.length) {
      showError(duplicatePostsMessage(duplicatePostNames));
      return;
    }
    await perform('posts', async () => {
      const data = await getData(
        await fetch(`/api/elections/${election._id}/configuration`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ posts }),
        })
      );
      setPostEditorOpen(false);
      return data;
    });
  }

  function duplicatePostNamesFromText(value) {
    return findDuplicatePostNames(
      value
        .split(/\r?\n/)
        .map((line) => ({ name: line.split('|')[0].trim() }))
        .filter((post) => post.name)
    );
  }

  async function copyCandidateRegistrationLink() {
    const link = `${window.location.origin}/elections/${election._id}/register`;
    try {
      await navigator.clipboard.writeText(link);
      setMessage('Candidate registration link copied.');
      setError('');
    } catch {
      showError(`Unable to copy the candidate registration link: ${link}`);
    }
  }

  async function openPostEditor() {
    setPostsText(
      (election.posts || [])
        .map(
          (post) =>
            `${post.name} | ${(post.candidates || [])
              .map((candidate) => candidate.name)
              .join(', ')}`
        )
        .join('\n')
    );
    setPostEditorOpen(true);
  }

  const postEditorDuplicates = duplicatePostNamesFromText(postsText);

  async function generateResultsPdf() {
    setBusy('results-pdf');
    setError('');
    try {
      const data = await getData(
        await fetch(`/api/elections/${election._id}/reports`, {
          method: 'POST',
        })
      );
      setMessage(data.message);
      await loadReportVersions();
      await downloadFile(
        `/api/elections/${election._id}/reports?version=${data.report.version}`
      );
    } catch (reportError) {
      showError(reportError.message || 'Unable to generate results report.');
    } finally {
      setBusy('');
    }
  }

  async function updateBallot(ballot, candidateId) {
    if (!candidateId) return;
    await perform('ballot-update', async () =>
      getData(
        await fetch(`/api/elections/${election._id}/votes/${ballot._id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ candidateId }),
        })
      )
    );
    await loadBallots();
    if (results) await loadResults();
  }

  async function deleteBallot(ballot) {
    if (
      !window.confirm(
        'Delete this anonymous ballot? The voter remains marked as having voted so the one-vote-per-post rule is preserved.'
      )
    ) {
      return;
    }
    await perform('ballot-delete', async () =>
      getData(
        await fetch(`/api/elections/${election._id}/votes/${ballot._id}`, {
          method: 'DELETE',
        })
      )
    );
    await loadBallots();
    if (results) await loadResults();
  }

  const canImportVoters =
    manager &&
    ['draft', 'rejected', 'approved'].includes(election.status) &&
    election.votingStatus === 'closed' &&
    !election.openedAt;
  const canEditPosts =
    ['draft', 'rejected', 'approved'].includes(election.status) &&
    !election.openedAt &&
    election.votingStatus === 'closed';

  return (
    <article className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <p>{error}</p>
          {error.includes('Organizer KYC') ? (
            <Link
              href="/elections#election-organizer-kyc"
              className="mt-1 inline-block font-semibold underline"
            >
              Open Election Organizer KYC
            </Link>
          ) : null}
        </div>
      ) : null}
      {message ? (
        <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{election.electionName}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {election.cooperativeName}
          </p>
        </div>
        <span className="rounded-full bg-muted px-3 py-1 text-[11px] font-bold tracking-wide">
          {statusLabel(election.lifecycleStatus || election.status)}
          {active ? ` · ${String(election.votingStatus || 'closed').toUpperCase()}` : ''}
        </span>
      </div>

      {branchUser ? (
        <p className="text-sm text-muted-foreground">
          Branch: {currentUser.branchName}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
          <p>
            Starts: {formatEastAfricaDateTime(election.electionStartAt || election.electionDate)}
          </p>
          {election.electionEndAt ? (
            <p>Ends: {formatEastAfricaDateTime(election.electionEndAt)}</p>
          ) : null}
          <p>Branches: {(election.branches || []).length}</p>
          <p>Posts: {(election.posts || []).length}</p>
          <p>Voters: {(election.voters || []).length}</p>
        </div>
      )}

      {electionSuperAdmin &&
      election.packageSnapshot?.packageId &&
      ['approved', 'activated', 'completed'].includes(election.status) ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-4">
          <div className="text-sm">
            <p className="font-semibold">
              {election.packageSnapshot.name} · {election.packageSnapshot.currency || 'KES'}{' '}
              {Number(election.packageSnapshot.amount || 0).toLocaleString()}
            </p>
            <p className="text-xs text-muted-foreground">
              Hosting payment: {String(election.paymentStatus || 'pending').toUpperCase()}
              {election.paymentStatus !== 'paid' && election.votingStatus === 'closed'
                ? ' · final results remain locked'
                : ''}
            </p>
          </div>
          {election.paymentStatus !== 'paid' ? (
            <Link
              href={`/elections/${election._id}/payment`}
              className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
            >
              Pay hosting fee
            </Link>
          ) : null}
        </section>
      ) : null}

      {issuedCode ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
            One-time activation code — share securely
          </p>
          <code className="mt-2 block break-all rounded-lg bg-background px-3 py-2 text-xs">
            {issuedCode}
          </code>
          <p className="mt-2 text-xs text-muted-foreground">
            The code is shown only in this approval session.
          </p>
        </div>
      ) : null}
      <Tabs value={cardTab} onValueChange={setCardTab} className="gap-4">
        <div className="overflow-x-auto">
          <TabsList className="h-auto min-w-max justify-start">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            {(manager || branchUser) ? <TabsTrigger value="candidates">Candidates</TabsTrigger> : null}
            <TabsTrigger value="actions">Election controls</TabsTrigger>
            {(manager || branchUser || isPlatformOwner) ? <TabsTrigger value="voters">Voters & booths</TabsTrigger> : null}
            <TabsTrigger value="activity">Turnout & reports</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="overview" forceMount className="space-y-4 data-[state=inactive]:hidden">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-background p-4">
          <p className="text-xs text-muted-foreground">Candidate applications</p>
          <p className="mt-1 text-xl font-bold">{(election.candidateApplications || []).length}</p>
          <p className="text-xs text-muted-foreground">
            {(election.candidateApplications || []).filter((application) => application.status === 'pending').length} awaiting review
          </p>
        </div>
        {!branchUser ? (
          <div className="rounded-xl border border-border bg-background p-4">
            <p className="text-xs text-muted-foreground">Voter register</p>
            <p className="mt-1 text-sm font-bold">{statusLabel(election.voterRegisterStatus || 'not_submitted')}</p>
            <p className="text-xs text-muted-foreground">{(election.voters || []).length} registered voters</p>
          </div>
        ) : null}
        <div className="rounded-xl border border-border bg-background p-4">
          <p className="text-xs text-muted-foreground">Voting</p>
          <p className="mt-1 text-sm font-bold">{active ? statusLabel(election.votingStatus) : 'NOT ACTIVATED'}</p>
          <p className="text-xs text-muted-foreground">Results are locked until close</p>
        </div>
      </div>
      {isPlatformOwner && election.status === 'pending_approval' ? (
        <details className="rounded-lg border border-border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">
            Review complete election setup
          </summary>
          <div className="mt-3 space-y-3 text-xs">
            <p>
              <strong>Election Super Admin:</strong>{' '}
              {election.electionSuperAdminEmail}
            </p>
            <p>
              <strong>Branches:</strong> {(election.branches || []).join(', ')}
            </p>
            <div>
              <strong>Posts and candidates:</strong>
              {(election.posts || []).map((post) => (
                <p key={post._id} className="mt-1">
                  {post.name}:{' '}
                  {(post.candidates || [])
                    .map((candidate) => candidate.name)
                    .join(', ')}
                </p>
              ))}
            </div>
            <div>
              <strong>Voter register:</strong>
              <div className="mt-1 max-h-40 space-y-1 overflow-auto">
                {(election.voters || []).map((voter) => (
                  <p key={voter.membershipId}>
                    {voter.name} · {voter.membershipId} · {voter.branch}
                  </p>
                ))}
              </div>
            </div>
          </div>
        </details>
      ) : null}

      {isPlatformOwner &&
      ['draft', 'rejected'].includes(election.status) ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onEdit(election)}
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            Edit setup
          </button>
          <button
            type="button"
            disabled={busy === 'submit'}
            onClick={() => onSubmit(election._id)}
            className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
          >
            {busy === 'submit' ? 'Submitting…' : 'Submit for approval'}
          </button>
        </div>
      ) : null}

      {(manager &&
        ['draft', 'pending_approval', 'approved', 'rejected'].includes(election.status) &&
        election.votingStatus === 'closed' &&
        !election.openedAt) ||
      (isPlatformOwner && isElectionEnded(election)) ? (
        <ElectionDeleteAction
          electionId={election._id}
          electionName={election.electionName}
          isEnded={isElectionEnded(election)}
          onDeleted={onRefresh}
        />
      ) : null}
      {electionSuperAdmin ? (
        <Dialog>
          <DialogTrigger asChild>
            <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted">
              Disputes and evidence
            </button>
          </DialogTrigger>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Disputes and evidence</DialogTitle>
              <DialogDescription>Submit and review disputes for this election.</DialogDescription>
            </DialogHeader>
            <ElectionDisputePanel election={election} />
          </DialogContent>
        </Dialog>
      ) : null}
        </TabsContent>

      <TabsContent value="candidates" forceMount className="space-y-4 data-[state=inactive]:hidden">
      {manager || branchUser ? (
        <section className="space-y-3 rounded-xl border border-border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-semibold">
                {branchUser
                  ? `${currentUser.branchName} candidate applications`
                  : 'Candidate applications'}
              </h4>
              <p className="text-sm text-muted-foreground">
                {branchUser
                  ? 'Applications from your branch are shown here.'
                  : 'Share this public link with candidates.'}
              </p>
            </div>
            {manager ? (
              <button
                type="button"
                onClick={copyCandidateRegistrationLink}
                className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
              >
                Copy registration link
              </button>
            ) : null}
          </div>
          {manager ? (
            <Link
              href={`/elections/${election._id}/register`}
              className="block break-all text-sm text-primary underline"
            >
              /elections/{election._id}/register
            </Link>
          ) : null}
          {(election.candidateApplications || []).length ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {election.candidateApplications.map((application) => (
                <div
                  key={application._id}
                  className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[4rem_1fr_4rem]"
                >
                  <img
                    src={application.photoUrl}
                    alt={`${application.fullName} photo`}
                    className="h-16 w-16 rounded-full border border-border object-cover"
                  />
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold">{application.fullName}</p>
                    <p>{application.branch} · {application.postName}</p>
                    {application.slogan ? (
                      <p className="mt-1 text-muted-foreground">
                        &quot;{application.slogan}&quot;
                      </p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      Status: {statusLabel(application.status)}
                    </p>
                    {application.status === 'pending' &&
                    canReviewCandidateApplication(
                      currentUser,
                      election,
                      application
                    ) ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy === `candidate-${application._id}`}
                          onClick={() =>
                            reviewCandidateApplication(application, 'approved')
                          }
                          className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                        >
                          Approve candidate
                        </button>
                        <button
                          type="button"
                          disabled={busy === `candidate-${application._id}`}
                          onClick={() =>
                            reviewCandidateApplication(application, 'rejected')
                          }
                          className="rounded-md border border-destructive/40 px-2.5 py-1.5 text-xs font-semibold text-destructive disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <img
                    src={application.logoUrl}
                    alt={`${application.fullName} logo`}
                    className="h-16 w-16 rounded border border-border object-contain"
                  />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No candidate applications have been submitted.
            </p>
          )}
        </section>
      ) : null}
      </TabsContent>

      <TabsContent value="actions" forceMount className="space-y-4 data-[state=inactive]:hidden">
      {isPlatformOwner && election.status === 'pending_approval' ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={busy === 'review'}
            onClick={() => onApprove(election._id)}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy === 'review' ? 'Reviewing…' : 'Approve and generate activation code'}
          </button>
          <button
            type="button"
            disabled={busy === 'review'}
            onClick={() => onReject(election._id)}
            className="rounded-lg border border-destructive/40 px-4 py-2.5 text-sm font-semibold text-destructive disabled:opacity-60"
          >
            Return for changes
          </button>
        </div>
      ) : null}

      {canActivate ? (
        <div className="rounded-2xl border border-cyan-400/50 bg-cyan-500/10 p-5 shadow-[0_0_26px_rgba(34,211,238,0.28)] animate-pulse">
          <p className="text-center text-sm font-black uppercase tracking-[0.16em] text-cyan-700 dark:text-cyan-200">
            ENTER CODE TO ACTIVATE ELECTION
          </p>
          <input
            value={activationCode}
            onChange={(event) => setActivationCode(event.target.value)}
            autoComplete="one-time-code"
            className="mt-3 w-full rounded-lg border border-cyan-400/40 bg-background px-3 py-2.5 text-center font-mono text-sm tracking-wider"
            placeholder="Paste one-time activation code"
          />
          <button
            type="button"
            disabled={busy === 'activate'}
            onClick={() =>
              perform('activate', async () =>
                getData(
                  await fetch(`/api/elections/${election._id}/activate`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ activationCode }),
                  })
                )
              ).then((data) => {
                if (data) setActivationCode('');
              })
            }
            className="mt-3 w-full rounded-lg bg-cyan-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
          >
            {busy === 'activate' ? 'Activating…' : 'Activate election'}
          </button>
        </div>
      ) : null}

      {manager ? (
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          {active ? <button
            type="button"
            disabled={busy === 'control'}
            onClick={() =>
              updateVotingStatus(
                election.votingStatus === 'open' ? 'close' : 'open'
              )
            }
            className={`rounded-lg px-3 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
              election.votingStatus === 'open'
                ? 'bg-destructive hover:bg-destructive/90'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {election.votingStatus === 'open'
              ? 'Close election'
              : 'Open election'}
          </button> : null}
          <Dialog open={closeDialogOpen} onOpenChange={setCloseDialogOpen}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Close election</DialogTitle>
                <DialogDescription>Verify your identity before stopping voting.</DialogDescription>
              </DialogHeader>
            <div className="w-full space-y-3">
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              {message ? <p role="status" className="text-sm text-emerald-700">{message}</p> : null}
              <p className="text-sm font-semibold">
                Email verification and typed confirmation are required to close
                voting.
              </p>
              <label className="block text-sm">
                Signed-in email address
                <input
                  type="email"
                  required
                  value={closeEmail}
                  onChange={(event) => setCloseEmail(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                />
              </label>
              {!closeCodeSent ? (
                <button
                  type="button"
                  disabled={busy === 'close-code'}
                  onClick={requestCloseCode}
                  className="rounded-lg border border-border px-3 py-2 text-sm font-medium disabled:opacity-60"
                >
                  {busy === 'close-code' ? 'Sending code…' : 'Email me a close code'}
                </button>
              ) : (
                <>
                  <label className="block text-sm">
                    Six-digit email code
                    <input
                      inputMode="numeric"
                      maxLength={6}
                      value={closeCode}
                      onChange={(event) =>
                        setCloseCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono"
                    />
                  </label>
                  <label className="block text-sm">
                    Type CONFIRM to stop voting
                    <input
                      value={closeConfirmation}
                      onChange={(event) =>
                        setCloseConfirmation(event.target.value)
                      }
                      className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={
                      busy === 'close-election' ||
                      closeConfirmation !== 'CONFIRM' ||
                      closeCode.length !== 6
                    }
                    onClick={confirmElectionClose}
                    className="rounded-lg bg-destructive px-3 py-2 text-sm font-semibold text-destructive-foreground disabled:opacity-60"
                  >
                    {busy === 'close-election' ? 'Closing…' : 'Confirm and close election'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setCloseDialogOpen(false)}
                className="ml-2 rounded-lg border border-border px-3 py-2 text-sm"
              >
                Cancel
              </button>
            </div>
            </DialogContent>
          </Dialog>
          {active ? <button
            type="button"
            onClick={() =>
              perform('turnout', async () => {
                const data = await getData(
                  await fetch(`/api/elections/${election._id}/turnout`, {
                    cache: 'no-store',
                  })
                );
                setTurnout(data.turnout);
                return { message: 'Turnout refreshed.' };
              })
            }
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            Refresh turnout
          </button> : null}
          {active && election.votingStatus === 'closed' ? (
            <button
              type="button"
              disabled={busy === 'results-pdf'}
              onClick={generateResultsPdf}
              className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60"
            >
              Generate official PDF report
            </button>
          ) : null}
          {canViewAudit ? (
            <>
              <button
                type="button"
                onClick={toggleAuditLog}
                className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
              >
                {auditVisible ? 'Hide audit log' : 'View audit log'}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadFile(`/api/elections/${election._id}/audit`).catch(
                    (downloadError) => showError(downloadError.message)
                  )
                }
                className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
              >
                Download audit Excel
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadFile(
                    `/api/elections/${election._id}/audit?format=pdf`
                  ).catch((downloadError) => showError(downloadError.message))
                }
                className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
              >
                Download audit PDF
              </button>
            </>
          ) : null}
          <button
            type="button"
            onClick={() =>
              downloadFile(`/api/elections/${election._id}/branch-logins`).catch(
                (downloadError) => showError(downloadError.message)
              )
            }
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            Download branch logins Excel
          </button>
          <button
            type="button"
            onClick={() =>
              downloadFile(
                `/api/elections/${election._id}/branch-logins?format=pdf`
              ).catch((downloadError) => showError(downloadError.message))
            }
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            Download branch logins PDF
          </button>
          <button
            type="button"
            onClick={() =>
              downloadFile(`/api/elections/${election._id}/voter-codes`).catch(
                (downloadError) => showError(downloadError.message)
              )
            }
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            Download voter codes
          </button>
          {isPlatformOwner &&
          active &&
          election.votingStatus === 'closed' ? <button
            type="button"
            onClick={() => loadBallots().then(() => setCardTab('activity')).catch((loadError) => showError(loadError.message))}
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            Manage anonymous ballots
          </button> : null}
          {manager && canEditPosts ? (
            <>
            <Dialog open={postEditorOpen} onOpenChange={setPostEditorOpen}>
              <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Edit posts and candidates</DialogTitle>
                  <DialogDescription>Update the election posts before voting begins.</DialogDescription>
                </DialogHeader>
            <div className="w-full space-y-2">
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              <label className="block text-sm font-medium">
                Posts and candidates — one per line: Post | Candidate A, Candidate B
                <textarea
                  rows={5}
                  value={postsText}
                  onChange={(event) => setPostsText(event.target.value)}
                  className="mt-2 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal"
                />
              </label>
              {postEditorDuplicates.length ? (
                <p role="alert" className="text-sm text-destructive">
                  {duplicatePostsMessage(postEditorDuplicates)}
                </p>
              ) : null}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy === 'posts' || postEditorDuplicates.length > 0}
                  onClick={savePosts}
                  className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
                >
                  Save posts
                </button>
                <button
                  type="button"
                  onClick={() => setPostEditorOpen(false)}
                  className="rounded-lg border border-border px-3 py-2 text-sm"
                >
                  Cancel
                </button>
              </div>
            </div>
              </DialogContent>
            </Dialog>
            <button
              type="button"
              onClick={openPostEditor}
              className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
            >
              Edit posts and candidates
            </button>
            </>
          ) : null}
        </div>
      ) : null}

      {active ? (
        <button
          type="button"
          disabled={
            election.votingStatus !== 'closed' ||
            (Boolean(election.packageSnapshot?.packageId) &&
              election.paymentStatus !== 'paid' &&
              !isPlatformOwner)
          }
          onClick={() =>
            loadResults().then(() => setCardTab('activity')).catch((loadError) => showError(loadError.message))
          }
          className="dashboard-feature-action rounded-lg px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
        >
          {election.votingStatus === 'closed'
            ? election.packageSnapshot?.packageId &&
              election.paymentStatus !== 'paid'
              ? isPlatformOwner
                ? 'View final results (payment pending)'
                : 'Results locked pending hosting payment'
              : 'View final results'
            : 'Results locked until close'}
        </button>
      ) : null}

      {active &&
      election.votingStatus === 'closed' &&
      reportVersions.length ? (
        <section className="space-y-2 rounded-xl border border-border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold">Official report archive</h4>
            <Link
              href={`/elections/${election._id}/results`}
              className="text-sm text-primary underline"
            >
              Public results page
            </Link>
          </div>
          {reportVersions.map((report) => (
            <button
              key={report._id}
              type="button"
              onClick={() =>
                downloadFile(
                  `/api/elections/${election._id}/reports?version=${report.version}`
                ).catch((downloadError) => showError(downloadError.message))
              }
              className="block w-full rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted"
            >
              Version {report.version} ·{' '}
              {new Date(report.generatedAt).toLocaleString()} ·{' '}
              {report.verificationCode}
            </button>
          ))}
        </section>
      ) : null}
      </TabsContent>

      <TabsContent value="voters" forceMount className="space-y-4 data-[state=inactive]:hidden">
      {manager && canImportVoters ? (
        <section className="space-y-3 rounded-xl border border-border bg-background p-4">
          <div>
            <h4 className="font-semibold">Voter register</h4>
            <p className="mt-1 text-sm text-muted-foreground">
              Download the Excel template, fill in one voter per row, then upload it.
              {election.physicalVotingEnabled
                ? 'Name, Member / Admission No, and Class are required; Branch may be blank to use Class as the branch, and booth-only voters may leave both contact fields blank.'
                : 'Name, Member No, and Branch are required.'}{' '}
              Email and Phone may be required by the hosting package.
              Duplicate names and Member Nos are rejected;
              supplied email addresses and phone numbers must also be unique.
            </p>
            <p className="mt-2 text-sm">
              Official roster review:{' '}
              <strong>{statusLabel(election.voterRegisterStatus || 'not_submitted')}</strong>.
              {' '}Activation requires an independent Super Admin check against the
              institution&apos;s official roster. Any voter-register edit requires a new
              review.
            </p>
            {election.voterRegisterStatus !== 'approved' ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Uploading submits the register but does not approve it. A platform Super Admin
                must open the election workspace and select “Review voter register,” compare
                the entries with the institution&apos;s official roster, then approve it here.
              </p>
            ) : null}
            {election.voterRegisterStatus === 'rejected' &&
            election.voterRegisterReviewNote ? (
              <p className="mt-2 text-sm text-destructive">
                Review feedback: {election.voterRegisterReviewNote}
              </p>
            ) : null}
            {election.voterRegisterStatus === 'not_submitted' &&
            election.voters?.length ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Upload the existing voter list again to submit it for independent review.
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={downloadingVoterTemplate}
              onClick={downloadVoterTemplate}
              className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60"
            >
              {downloadingVoterTemplate ? 'Preparing template…' : 'Download Excel template'}
            </button>
            <label className="inline-flex cursor-pointer items-center rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted">
              {uploading ? 'Uploading…' : 'Upload voter workbook (.xlsx or .csv)'}
              <input
                type="file"
                accept=".xlsx,.csv"
                className="sr-only"
                disabled={uploading}
                onChange={(event) => {
                  importWorkbook(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </label>
          </div>
        </section>
      ) : null}

      {manager ? (
        <section className="space-y-3 rounded-xl border border-border bg-background p-4">
          <div>
            <h4 className="font-semibold">Physical voting booths</h4>
            <p className="mt-1 text-sm text-muted-foreground">
              When enabled, voters without phone or email can vote at a private booth.
              A booth official checks the pupil in person against the independently
              approved school register using admission number and class, then issues a
              short-lived single-use code. The booth is private: officials cannot see
              the voter&apos;s selections. Booth and online voting share the same
              voter register and one-vote checks.
            </p>
          </div>
          {canImportVoters ? (
            <button
              type="button"
              disabled={busy === 'physical-voting'}
              onClick={() => changePhysicalVoting(!election.physicalVotingEnabled)}
              className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60"
            >
              {busy === 'physical-voting'
                ? 'Saving…'
                : election.physicalVotingEnabled
                  ? 'Disable physical booth voting'
                  : 'Enable physical booth voting'}
            </button>
          ) : (
            <p className="text-sm font-semibold">
              Physical booth voting: {election.physicalVotingEnabled ? 'Enabled' : 'Disabled'}
            </p>
          )}
        </section>
      ) : null}

      {isPlatformOwner ? (
        <ElectionVoterRegisterReview
          election={election}
          onReviewed={onRefresh}
        />
      ) : null}

      {manager || branchUser ? (
        <ElectionVoterDirectory
          electionId={election._id}
          electionName={election.electionName}
          voters={isPlatformOwner ? undefined : election.voters}
          defaultOpen={branchUser}
          showPhone={!branchUser || branchAdmin}
          showFullCodes={isPlatformOwner}
          canResend={branchAdmin || isPlatformOwner}
          physicalVotingEnabled={election.physicalVotingEnabled}
        />
      ) : null}
      </TabsContent>

      <TabsContent value="activity" forceMount className="space-y-4 data-[state=inactive]:hidden">
      {turnout ? (
        <section className="rounded-xl border border-border bg-background p-4">
          <h4 className="font-semibold">Turnout · {turnout.votingStatus}</h4>
          <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
            <p>Total: {turnout.totalVoters}</p>
            <p>Voted: {turnout.voted}</p>
            <p>Not yet voted: {turnout.notVoted}</p>
          </div>
          {turnout.overall ? (
            <p className="mt-2 border-t border-border pt-2 text-sm font-medium">
              All branches: {turnout.overall.voted} / {turnout.overall.totalVoters}{' '}
              voted ({turnout.overall.percentage}%)
            </p>
          ) : null}
          {turnout.branches?.length > 1 ? (
            <div className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
              {turnout.branches.map((branch) => (
                <p key={branch.branch}>
                  {branch.branch}: {branch.voted} / {branch.total} voted (
                  {branch.percentage}%) · {branch.notVoted} not yet voted
                </p>
              ))}
            </div>
          ) : null}
          {turnout.roster ? (
            <details className="mt-3 border-t border-border pt-3">
              <summary className="cursor-pointer text-sm font-medium">
                Voter follow-up list (who voted / not voted)
              </summary>
              <div className="mt-2 max-h-60 overflow-auto text-xs">
                {turnout.roster.map((voter) => (
                  <p key={voter.membershipId} className="py-1">
                    {voter.name} · {voter.membershipId} · {voter.branch} ·{' '}
                    {voter.hasVoted ? 'Voted' : 'Not voted'}
                  </p>
                ))}
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {results && election.votingStatus === 'closed' ? (
        <section className="space-y-3 rounded-xl border border-border bg-background p-4">
          <h4 className="font-semibold">Final results</h4>
          {results.posts.map((post) => (
            <div key={post.postId} className="rounded-lg border border-border p-3">
              <div className="flex justify-between gap-2">
                <p className="font-medium">{post.name}</p>
                <p className="text-sm text-muted-foreground">
                  {post.totalVotesCast} votes · {post.totalAbstained} abstained ·{' '}
                  {post.totalDidNotVote} did not vote
                </p>
              </div>
              {post.candidates.map((candidate) => (
                <p
                  key={candidate.candidateId}
                  className="mt-1 flex justify-between gap-2 text-sm"
                >
                  <span>{candidate.name}</span>
                  <span>
                    {candidate.votes} · {candidate.percentage}%
                  </span>
                </p>
              ))}
              <p className="mt-2 text-sm font-semibold">
                {post.winner.status === 'tie'
                  ? `TIE - Rerun Required: ${post.winner.tiedCandidates.join(', ')}`
                  : post.winner.status === 'winner'
                    ? `WINNER: ${post.winner.name}`
                    : 'No votes recorded'}
              </p>
            </div>
          ))}
          {currentUser.role !== 'branch_admin' &&
          results.branches?.length ? (
            <details className="space-y-3 rounded-lg border border-border p-3">
              <summary className="cursor-pointer font-medium">
                Final results by branch
              </summary>
              <div className="mt-3 space-y-3">
                {results.branches.map((branch) => (
                  <div
                    key={branch.branch}
                    className="rounded-lg border border-border p-3"
                  >
                    <h5 className="font-semibold">{branch.branch}</h5>
                    {branch.posts.map((post) => (
                      <div key={post.postId} className="mt-2 text-sm">
                        <p className="font-medium">{post.name}</p>
                        {post.candidates.map((candidate) => (
                          <p
                            key={candidate.candidateId}
                            className="flex justify-between gap-2"
                          >
                            <span>{candidate.name}</span>
                            <span>
                              {candidate.votes} · {candidate.percentage}%
                            </span>
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {auditVisible && canViewAudit ? (
        <section className="space-y-3 rounded-xl border border-border bg-background p-4">
          <div>
            <h4 className="font-semibold">Election audit log</h4>
            {auditIntegrity ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Chain integrity: {auditIntegrity.status} ·{' '}
                {auditIntegrity.chainedEntries} chained entries ·{' '}
                {auditIntegrity.legacyEntries} legacy entries
              </p>
            ) : null}
          </div>
          <div className="max-h-96 space-y-2 overflow-auto">
            {auditEntries.map((entry) => (
              <article
                key={entry._id}
                className="rounded-lg border border-border p-3 text-xs"
              >
                <p className="font-semibold">
                  {new Date(entry.createdAt).toLocaleString()} · {entry.action}
                </p>
                <p className="text-muted-foreground">
                  IP address: {entry.ipAddress || 'Not available'} · Browser ID:{' '}
                  {entry.browserId || 'Not available'} · Session hash:{' '}
                  {entry.sessionIdHash || 'Not available'} · Location:{' '}
                  {entry.location || 'Location not known'}
                </p>
                <p className="mt-1 break-all text-muted-foreground">
                  Audit chain #{entry.chainSequence || 'legacy'} ·{' '}
                  {entry.chainStatus || 'legacy-unverified'} · hash{' '}
                  {entry.entryHash || 'Not available'}
                </p>
                <p className="mt-1">
                  {entry.actorName || entry.actorEmail || entry.metadata?.username || 'Name not recorded'} ·{' '}
                  {entry.actorRole}
                  {entry.metadata?.branch
                    ? ` · ${entry.metadata.branch}`
                    : ''}
                </p>
                <p className="mt-1">{entry.details}</p>
                {Object.keys(entry.metadata || {}).length ? (
                  <pre className="mt-2 overflow-auto whitespace-pre-wrap text-[10px] text-muted-foreground">
                    {JSON.stringify(entry.metadata, null, 2)}
                  </pre>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {isPlatformOwner &&
      election.votingStatus === 'closed' &&
      ballots.length ? (
        <details className="rounded-xl border border-border p-4">
          <summary className="cursor-pointer text-sm font-semibold">
            Platform Owner ballot controls ({ballots.length} anonymous ballots)
          </summary>
          <div className="mt-3 max-h-72 space-y-2 overflow-auto">
            {ballots.map((ballot) => {
              const post = (election.posts || []).find(
                (item) => String(item._id) === String(ballot.postId)
              );
              return (
                <div
                  key={ballot._id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2 text-xs"
                >
                  <span className="min-w-32 flex-1">
                    {post?.name || 'Election post'}
                  </span>
                  <select
                    value={String(ballot.candidateId)}
                    onChange={(event) =>
                      updateBallot(ballot, event.target.value)
                    }
                    className="rounded border border-input bg-background px-2 py-1"
                  >
                    {(post?.candidates || []).map((candidate) => (
                      <option key={candidate._id} value={String(candidate._id)}>
                        {candidate.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => deleteBallot(ballot)}
                    className="rounded border border-destructive/40 px-2 py-1 text-destructive"
                  >
                    Delete
                  </button>
                </div>
              );
            })}
          </div>
        </details>
      ) : null}

      {branchUser ? (
        <section className="space-y-3 rounded-xl border border-border bg-background p-4">
          <div>
            <h4 className="font-semibold">{currentUser.branchName} branch</h4>
            <p className="text-sm text-muted-foreground">
              {branchAdmin
                ? 'Search voters in your branch and resend voting codes, and see turnout counts. You cannot edit voter records or cast a ballot.'
                  : 'Search voters in your branch and see branch turnout and overall totals. Observer accounts cannot resend codes or cast a ballot.'}
            </p>
          </div>
          {turnout ? (
            <p className="text-sm font-medium">
              {currentUser.branchName}: {turnout.voted} / {turnout.totalVoters}{' '}
              voted ({turnout.percentage}%) · {turnout.notVoted} not yet voted
            </p>
          ) : null}
          <button
            type="button"
            onClick={loadTurnout}
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            Refresh turnout
          </button>
          {branchAdmin && election.physicalVotingEnabled ? (
            <form
              onSubmit={authorizeBoothVoter}
              className="space-y-3 border-t border-border pt-3"
            >
              <div>
                <h5 className="font-semibold">Authorize a physical booth voter</h5>
                <p className="mt-1 text-sm text-muted-foreground">
                  Verify the voter in person, then give them the one-time code to enter
                  on a private device using the link below. Codes expire after one hour.
                  You can issue another voter a code immediately.
                </p>
                <label className="mt-2 block text-sm">
                  Voting link (open in a private browser, signed out of official accounts)
                  <input readOnly value={siteOrigin ? `${siteOrigin}/elections/${election._id}/booth` : ''}
                    onFocus={(event) => event.target.select()}
                    className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
                </label>
              </div>
              <label className="block text-sm">
                Admission / Member No.
                <input
                  required
                  value={boothMembershipId}
                  onChange={(event) => setBoothMembershipId(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                Voter full name
                <input
                  required
                  value={boothFullName}
                  onChange={(event) => setBoothFullName(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                Class
                <input
                  required
                  value={boothClassName}
                  onChange={(event) => setBoothClassName(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                />
              </label>
              <button
                type="submit"
                disabled={
                  busy === 'booth-authorize' ||
                  election.votingStatus !== 'open'
                }
                className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
              >
                {busy === 'booth-authorize' ? 'Authorizing…' : 'Verify and issue booth code'}
              </button>
              {boothAccess ? (
                <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
                  Give this one-time code to {boothAccess.voterName}:{' '}
                  <code className="font-bold tracking-widest">{boothAccess.accessCode}</code>
                  {boothAccess.className ? ` · ${boothAccess.className}` : ''}
                  . Expires {new Date(boothAccess.expiresAt).toLocaleTimeString()}.
                </p>
              ) : null}
            </form>
          ) : null}
        </section>
      ) : null}
      {!turnout && !results && !auditVisible && !ballots.length && !branchUser ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          Turnout and reports will appear here when available. Use Election controls to load results or the audit log.
        </p>
      ) : null}
      </TabsContent>
      </Tabs>

    </article>
  );
}

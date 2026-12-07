'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  canManageElection,
  duplicatePostsMessage,
  findDuplicatePostNames,
  isBranchUser,
  isElectionSuperAdmin,
} from '@/lib/elections';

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
  onDelete,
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
  const [memberNoLookup, setMemberNoLookup] = useState('');
  const [lookupResult, setLookupResult] = useState(null);
  const [lookingUpVoter, setLookingUpVoter] = useState(false);
  const [results, setResults] = useState(null);
  const [reportVersions, setReportVersions] = useState([]);
  const [ballots, setBallots] = useState([]);
  const [auditEntries, setAuditEntries] = useState([]);
  const [auditVisible, setAuditVisible] = useState(false);
  const [postEditorOpen, setPostEditorOpen] = useState(false);
  const [postsText, setPostsText] = useState('');
  const [deleteSetupOpen, setDeleteSetupOpen] = useState(false);
  const [deleteCodeSent, setDeleteCodeSent] = useState(false);
  const [deleteCode, setDeleteCode] = useState('');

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
  }

  async function toggleAuditLog() {
    if (auditVisible) {
      setAuditVisible(false);
      return;
    }
    try {
      await loadAuditEntries();
      setAuditVisible(true);
    } catch (loadError) {
      showError(loadError.message || 'Unable to load audit log.');
    }
  }

  async function editAuditEntry(entry) {
    const details = window.prompt('Edit audit entry details', entry.details);
    if (details === null) return;
    try {
      await getData(
        await fetch(`/api/elections/${election._id}/audit/${entry._id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ details, metadata: entry.metadata }),
        })
      );
      await loadAuditEntries();
    } catch (editError) {
      showError(editError.message || 'Unable to edit audit entry.');
    }
  }

  async function deleteAuditEntry(entry) {
    if (!window.confirm(`Delete audit entry "${entry.action}"?`)) return;
    try {
      await getData(
        await fetch(`/api/elections/${election._id}/audit/${entry._id}`, {
          method: 'DELETE',
        })
      );
      await loadAuditEntries();
    } catch (deleteError) {
      showError(deleteError.message || 'Unable to delete audit entry.');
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

  async function deleteSetup() {
    setBusy('delete');
    try {
      const deleted = await onDelete(election._id, deleteCode);
      if (deleted) {
        setDeleteSetupOpen(false);
        setDeleteCodeSent(false);
        setDeleteCode('');
      }
    } catch (deleteError) {
      showError(deleteError.message || 'Unable to delete election setup.');
    } finally {
      setBusy('');
    }
  }

  async function requestDeleteCode() {
    setBusy('delete-code');
    setError('');
    try {
      const data = await getData(
        await fetch(`/api/elections/${election._id}/delete-otp`, {
          method: 'POST',
        })
      );
      setDeleteCodeSent(true);
      setDeleteCode('');
      setMessage(data.message);
    } catch (requestError) {
      showError(requestError.message || 'Unable to send the deletion OTP.');
    } finally {
      setBusy('');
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

  async function lookupVoter(event) {
    event.preventDefault();
    setLookingUpVoter(true);
    setLookupResult(null);
    setError('');
    setMessage('');
    try {
      const data = await getData(
        await fetch(`/api/elections/${election._id}/voters/lookup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ membershipId: memberNoLookup }),
          cache: 'no-store',
        })
      );
      setLookupResult(data.voter);
    } catch (lookupError) {
      showError(lookupError.message || 'Unable to look up this voter.');
    } finally {
      setLookingUpVoter(false);
    }
  }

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
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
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
            Starts: {new Date(election.electionStartAt || election.electionDate).toLocaleString()}
          </p>
          {election.electionEndAt ? (
            <p>Ends: {new Date(election.electionEndAt).toLocaleString()}</p>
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
            disabled={busy === 'delete'}
            onClick={() => {
              setDeleteCodeSent(false);
              setDeleteCode('');
              setDeleteSetupOpen(true);
            }}
            className="rounded-lg border border-destructive/40 px-3 py-2 text-sm font-medium text-destructive hover:bg-destructive/5 disabled:opacity-60"
          >
            Delete Setup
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

      {manager ? (
        <section className="space-y-3 rounded-xl border border-border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-semibold">Candidate applications</h4>
              <p className="text-sm text-muted-foreground">
                Share this public link with candidates.
              </p>
            </div>
            <button
              type="button"
              onClick={copyCandidateRegistrationLink}
              className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
            >
              Copy registration link
            </button>
          </div>
          <Link
            href={`/elections/${election._id}/register`}
            className="block break-all text-sm text-primary underline"
          >
            /elections/{election._id}/register
          </Link>
          {(election.candidateApplications || []).length ? (
            <div className="space-y-3">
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
                    {application.status === 'pending' ? (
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
          {closeDialogOpen ? (
            <div className="w-full space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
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
          ) : null}
          {active ? <button
            type="button"
            onClick={() =>
              window.open(`/elections/${election._id}/vote`, '_blank', 'noopener')
            }
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            Open voter ballot
          </button> : null}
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
            onClick={() => loadBallots().catch((loadError) => showError(loadError.message))}
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            Manage anonymous ballots
          </button> : null}
          {postEditorOpen && canEditPosts ? (
            <div className="w-full space-y-2 rounded-xl border border-border p-3">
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
          ) : manager && canEditPosts ? (
            <button
              type="button"
              onClick={openPostEditor}
              className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
            >
              Edit posts and candidates
            </button>
          ) : null}
          {deleteSetupOpen ? (
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby={`delete-election-${election._id}`}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            >
              <div className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-5 shadow-xl">
                <h3 id={`delete-election-${election._id}`} className="text-lg font-semibold">
                  Confirm election setup deletion
                </h3>
                <p className="text-sm text-muted-foreground">
                  A one-time code will be sent to your signed-in superadmin email.
                  The code expires after 30 minutes.
                </p>
                {error ? (
                  <p role="alert" className="text-sm text-destructive">{error}</p>
                ) : null}
                {deleteCodeSent ? (
                  <p className="text-sm text-emerald-700 dark:text-emerald-400">
                    A fresh deletion code was emailed to your signed-in address.
                  </p>
                ) : null}
                {!deleteCodeSent ? (
                  <button
                    type="button"
                    disabled={busy === 'delete-code'}
                    onClick={requestDeleteCode}
                    className="rounded-lg border border-border px-3 py-2 text-sm font-medium disabled:opacity-60"
                  >
                    {busy === 'delete-code' ? 'Sending code…' : 'Email me a deletion code'}
                  </button>
                ) : (
                  <>
                    <label className="block text-sm">
                      Six-digit email code
                      <input
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={deleteCode}
                        onChange={(event) =>
                          setDeleteCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono"
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy === 'delete-code'}
                        onClick={requestDeleteCode}
                        className="rounded-lg border border-border px-3 py-2 text-sm font-medium disabled:opacity-60"
                      >
                        {busy === 'delete-code' ? 'Sending code…' : 'Send a new code'}
                      </button>
                      <button
                        type="button"
                        disabled={busy === 'delete' || deleteCode.length !== 6}
                        onClick={deleteSetup}
                        className="rounded-lg bg-destructive px-3 py-2 text-sm font-semibold text-destructive-foreground disabled:opacity-60"
                      >
                        {busy === 'delete' ? 'Deleting…' : 'Verify code and delete'}
                      </button>
                    </div>
                  </>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteSetupOpen(false);
                      setDeleteCodeSent(false);
                      setDeleteCode('');
                    }}
                    className="rounded-lg border border-border px-3 py-2 text-sm font-medium"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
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
            loadResults().catch((loadError) => showError(loadError.message))
          }
          className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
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

      {manager && canImportVoters ? (
        <section className="space-y-3 rounded-xl border border-border bg-background p-4">
          <div>
            <h4 className="font-semibold">Voter register</h4>
            <p className="mt-1 text-sm text-muted-foreground">
              Download the Excel template, fill in one voter per row, then upload it.
              Name, Member No, and Branch are required; Email and Phone may be required
              by the hosting package.
            </p>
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
                  ? `TIE: ${post.winner.tiedCandidates.join(', ')}`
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
          <h4 className="font-semibold">Election audit log</h4>
          <div className="max-h-96 space-y-2 overflow-auto">
            {auditEntries.map((entry) => (
              <article
                key={entry._id}
                className="rounded-lg border border-border p-3 text-xs"
              >
                <p className="font-semibold">
                  {new Date(entry.createdAt).toLocaleString()} · {entry.action}
                </p>
                <p className="mt-1">
                  {entry.actorEmail || entry.metadata?.username || 'Voter'} ·{' '}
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
                {isPlatformOwner ? (
                  <div className="mt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => editAuditEntry(entry)}
                      className="text-primary underline"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteAuditEntry(entry)}
                      className="text-destructive underline"
                    >
                      Delete
                    </button>
                  </div>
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
                ? 'Your account can see turnout counts only. You cannot edit voter records or cast a ballot.'
                : 'Observer accounts can see their branch turnout and overall branch totals, but no voter names.'}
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
          {branchAdmin && active && election.votingStatus === 'open' ? (
            <>
              <form onSubmit={lookupVoter} className="flex flex-wrap gap-2">
                <input
                  required
                  value={memberNoLookup}
                  onChange={(event) => {
                    setMemberNoLookup(event.target.value);
                    setLookupResult(null);
                  }}
                  placeholder="Member No"
                  aria-label="Member No for one-voter lookup"
                  className="min-w-48 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={lookingUpVoter}
                  className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                >
                  {lookingUpVoter ? 'Searching…' : 'Find one voter code'}
                </button>
              </form>
              {lookupResult ? (
                <div className="rounded-lg border border-border p-3 text-sm">
                  <p>
                    {lookupResult.name} · {lookupResult.membershipId} ·{' '}
                    {lookupResult.branch}
                  </p>
                  <p className="mt-2">
                    Voting code:{' '}
                    <code className="font-bold">{lookupResult.votingCode}</code>
                  </p>
                </div>
              ) : null}
            </>
          ) : branchAdmin ? (
            <p className="text-sm text-muted-foreground">
              One-voter code lookup is available only while voting is open.
            </p>
          ) : null}
        </section>
      ) : null}

      {manager && active ? (
        <Link
          href={`/elections/${election._id}/vote`}
          className="text-xs text-muted-foreground underline"
        >
          Voter ballot link: /elections/{election._id}/vote
        </Link>
      ) : null}
    </article>
  );
}

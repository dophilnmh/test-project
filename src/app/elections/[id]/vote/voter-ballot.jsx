'use client';

import { useCallback, useEffect, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { jsPDF } from 'jspdf';
import { Check, ChevronLeft, ChevronRight, MapPin, ShieldCheck, SkipForward } from 'lucide-react';
import { getNextUnansweredPostIndex } from '@/lib/elections';
import CandidateColorFrame from '@/components/ui/CandidateColorFrame';

async function responseData(response) {
  const data = await response.json();
  if (!response.ok || !data.success) {
    const error = new Error(
      data.message || 'The request could not be completed.'
    );
    error.status = response.status;
    throw error;
  }
  return data;
}

export default function VoterBallot({ electionId, boothOnly = false }) {
  const [membershipId, setMembershipId] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [votingCode, setVotingCode] = useState('');
  const [physicalBoothEnabled, setPhysicalBoothEnabled] = useState(false);
  const [physicalBoothAvailable, setPhysicalBoothAvailable] = useState(false);
  const [usingBoothCode, setUsingBoothCode] = useState(boothOnly);
  const [className, setClassName] = useState('');
  const [boothAccessCode, setBoothAccessCode] = useState('');
  const [boothSessionEnded, setBoothSessionEnded] = useState(false);
  const [voter, setVoter] = useState(null);
  const [election, setElection] = useState(null);
  const [votedPostIds, setVotedPostIds] = useState([]);
  const [abstainedPostIds, setAbstainedPostIds] = useState([]);
  const [skippedPostIds, setSkippedPostIds] = useState([]);
  const [currentPostIndex, setCurrentPostIndex] = useState(0);
  const [selectedCandidateId, setSelectedCandidateId] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [receiptIssuedAt, setReceiptIssuedAt] = useState(null);
  const [loading, setLoading] = useState(false);
  const [restoringSession, setRestoringSession] = useState(true);
  const [busyPostId, setBusyPostId] = useState('');
  const [busyCandidateId, setBusyCandidateId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const applySession = useCallback((data) => {
    setVoter(data.voter);
    setElection(data.election);
    setBoothSessionEnded(false);
    setVotedPostIds(data.votedPostIds || []);
    setAbstainedPostIds(data.abstainedPostIds || []);
    setSkippedPostIds(data.skippedPostIds || []);
    setSelectedCandidateId('');
    const firstUnansweredPostIndex = getNextUnansweredPostIndex(
      data.election?.posts,
      data.votedPostIds,
      data.abstainedPostIds,
      data.skippedPostIds
    );
    setCurrentPostIndex(
      firstUnansweredPostIndex >= 0
        ? firstUnansweredPostIndex
        : Math.max(0, (data.election?.posts?.length || 1) - 1)
    );
    setReceiptNumber(data.receiptNumber || '');
    setReceiptIssuedAt(data.receiptIssuedAt || null);
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`/api/elections/${electionId}/booth`, { cache: 'no-store' })
      .then(responseData)
      .then((data) => {
        if (active) {
          setPhysicalBoothEnabled(Boolean(data.enabled));
          setPhysicalBoothAvailable(Boolean(data.available));
        }
      })
      .catch((boothError) => {
        if (active) {
          setError(
            boothError.message || 'Unable to check physical booth availability.'
          );
        }
      });
    return () => {
      active = false;
    };
  }, [electionId]);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        const response = await fetch(
          `/api/elections/${electionId}/voter-session`,
          { cache: 'no-store' }
        );
        if (response.status === 401) return;
        const data = await responseData(response);
        if (active) applySession(data);
      } catch (sessionError) {
        if (active) {
          setError(sessionError.message || 'Unable to restore voter session.');
        }
      } finally {
        if (active) setRestoringSession(false);
      }
    };
    restoreSession();
    return () => {
      active = false;
    };
  }, [applySession, electionId]);

  const verifyVoter = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const response = usingBoothCode
        ? await fetch(`/api/elections/${electionId}/booth`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ accessCode: boothAccessCode, membershipId, fullName, className }),
          })
        : await fetch(`/api/elections/${electionId}/voter-session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
            email,
            fullName,
            membershipId,
            phone,
            votingCode,
            }),
          });
      const data = await responseData(response);
      applySession(data);
      setEmail('');
      setFullName('');
      setMembershipId('');
      setClassName('');
      setPhone('');
      setVotingCode('');
      setBoothAccessCode('');
      setUsingBoothCode(boothOnly);
    } catch (verifyError) {
      setError(verifyError.message || 'Unable to verify voter.');
    } finally {
      setLoading(false);
    }
  };

  const applyProgress = (data) => {
    const nextVotedPostIds = data.votedPostIds || [];
    const nextAbstainedPostIds = data.abstainedPostIds || [];
    const nextSkippedPostIds = data.skippedPostIds || [];
    setVotedPostIds(nextVotedPostIds);
    setAbstainedPostIds(nextAbstainedPostIds);
    setSkippedPostIds(nextSkippedPostIds);
    setSelectedCandidateId('');
    if (data.sessionEnded) setBoothSessionEnded(true);
    if (data.receiptNumber) {
      setReceiptNumber(data.receiptNumber);
      setReceiptIssuedAt(data.receiptIssuedAt);
    }
    const nextPostIndex = getNextUnansweredPostIndex(
      election.posts,
      nextVotedPostIds,
      nextAbstainedPostIds,
      nextSkippedPostIds
    );
    setCurrentPostIndex(
      nextPostIndex >= 0 ? nextPostIndex : Math.max(0, election.posts.length - 1)
    );
  };

  const prepareNextBoothVoter = () => {
    setVoter(null);
    setElection(null);
    setVotedPostIds([]);
    setAbstainedPostIds([]);
    setSkippedPostIds([]);
    setSelectedCandidateId('');
    setReceiptNumber('');
    setReceiptIssuedAt(null);
    setBoothSessionEnded(false);
    setUsingBoothCode(true);
    setBoothAccessCode('');
    setError('');
    setMessage('The booth is ready for the next voter.');
  };

  const refreshProgressAfterConflict = async (conflictMessage) => {
    try {
      const response = await fetch(
        `/api/elections/${electionId}/voter-session`,
        { cache: 'no-store' }
      );
      const data = await responseData(response);
      applySession(data);
      setError('');
      setMessage('Your saved ballot progress was refreshed.');
    } catch {
      setError(conflictMessage);
    }
  };

  const castVote = async (post, candidateId) => {
    setBusyPostId(post.id);
    setBusyCandidateId(candidateId);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/elections/${electionId}/votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: post.id,
          candidateId,
        }),
      });
      const data = await responseData(response);
      setMessage(data.message);
      applyProgress(data);
    } catch (voteError) {
      if (voteError.status === 409) {
        await refreshProgressAfterConflict(voteError.message);
      } else {
        setError(voteError.message || 'Unable to record your vote.');
      }
      if (voteError.status === 401) {
        setVoter(null);
        setElection(null);
      }
    } finally {
      setBusyPostId('');
      setBusyCandidateId('');
    }
  };

  const updatePost = async (post, action) => {
    if (action === 'abstain' && !window.confirm('Abstaining is final. You will not be able to vote in this category. Continue?')) return;
    if (action === 'skip' && skippedPostIds.includes(post.id)) {
      setSelectedCandidateId('');
      setCurrentPostIndex((index) => (index + 1) % election.posts.length);
      setMessage('Skipped - You can still vote in this category.');
      return;
    }
    setBusyPostId(post.id);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/elections/${electionId}/votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: post.id,
          [action]: true,
        }),
      });
      const data = await responseData(response);
      setMessage(data.message);
      applyProgress(data);
    } catch (voteError) {
      if (voteError.status === 409) {
        await refreshProgressAfterConflict(voteError.message);
      } else {
        setError(voteError.message || 'Unable to update this category.');
      }
      if (voteError.status === 401) {
        setVoter(null);
        setElection(null);
      }
    } finally {
      setBusyPostId('');
    }
  };

  const moveToPreviousPost = () => {
    setSelectedCandidateId('');
    setCurrentPostIndex((index) => Math.max(0, index - 1));
  };

  const moveToNextPost = () => {
    setSelectedCandidateId('');
    setCurrentPostIndex((index) =>
      Math.min((election?.posts?.length || 1) - 1, index + 1)
    );
  };

  const downloadReceipt = async () => {
    if (!receiptNumber || !election) return;
    try {
      const logo = new Image();
      logo.src = '/logo.jpeg';
      await logo.decode();
      const doc = new jsPDF();
      doc.setFillColor(16, 63, 145);
      doc.rect(0, 0, 210, 54, 'F');
      doc.addImage(logo, 'JPEG', 18, 9, 36, 36);
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(24);
      doc.text('NimblyPolls', 62, 25);
      doc.setFontSize(12);
      doc.text('VOTING RECEIPT', 62, 36);
      doc.setTextColor(16, 63, 145);
      doc.setFontSize(12);
      doc.text('RECEIPT CODE', 20, 75);
      doc.setFontSize(22);
      doc.text(doc.splitTextToSize(receiptNumber, 170), 20, 87);
      doc.setTextColor(30, 41, 59);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(12);
      const issued = new Date(receiptIssuedAt);
      doc.text(doc.splitTextToSize(`Election: ${election.name}`, 170), 20, 112);
      doc.text(`Date: ${issued.toLocaleDateString()}`, 20, 136);
      doc.text(`Time: ${issued.toLocaleTimeString()}`, 20, 148);
      doc.text(`Voter number: ${voter?.membershipId || 'Not available'}`, 20, 160);
      doc.setFontSize(10);
      doc.text(
        'This receipt proves participation only and does not include candidate choices.',
        20,
        180,
        { maxWidth: 170 }
      );
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(16, 63, 145);
      doc.setFontSize(18);
      doc.text('Thank you for voting!', 105, 212, { align: 'center' });
      doc.save(`${electionId}-voter-receipt.pdf`);
    } catch (receiptError) {
      setError(receiptError.message || 'Unable to download your receipt.');
    }
  };

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-background px-4 pb-12 pt-28 text-foreground sm:px-6">
        <div className="mx-auto max-w-3xl space-y-6">
          <header className="rounded-2xl border border-border bg-card p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              Secure secret ballot
            </p>
            <h1 className="mt-2 text-2xl font-bold">
              {election?.name || 'Election Voting'}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your voter code is separate from branch staff login codes. Your candidate selection is not connected to your voter identity.
            </p>
          </header>

          {error ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {message ? (
            <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
              {message}
            </p>
          ) : null}

          {restoringSession ? (
            <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
              Checking for an active voter session…
            </p>
          ) : !voter ? (
            <form
              onSubmit={verifyVoter}
              className="space-y-4 rounded-2xl border border-border bg-card p-6"
            >
              {physicalBoothEnabled && !boothOnly ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setUsingBoothCode(false)}
                    aria-pressed={!usingBoothCode}
                    className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                      !usingBoothCode
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border'
                    }`}
                  >
                    Online voter
                  </button>
                  <button
                    type="button"
                    disabled={!physicalBoothAvailable}
                    onClick={() => setUsingBoothCode(true)}
                    aria-pressed={usingBoothCode}
                    className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                      usingBoothCode && physicalBoothAvailable
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border disabled:cursor-not-allowed disabled:opacity-50'
                    }`}
                  >
                    Physical booth
                  </button>
                </div>
              ) : null}
              {(physicalBoothEnabled || boothOnly) && !physicalBoothAvailable ? (
                <p className="text-sm text-muted-foreground">
                  Physical booth voting is available only while the election is open.
                </p>
              ) : null}
              {usingBoothCode ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Enter the details checked by the election official and your one-time
                    code. Use this screen privately.
                  </p>
                  <label className="block text-sm font-medium">
                    Admission / Member No.
                    <input required maxLength={100} value={membershipId}
                      onChange={(event) => setMembershipId(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5" />
                  </label>
                  <label className="block text-sm font-medium">
                    Full name
                    <input required maxLength={120} autoComplete="name" value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5" />
                  </label>
                  <label className="block text-sm font-medium">
                    Class
                    <input required maxLength={100} value={className}
                      onChange={(event) => setClassName(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5" />
                  </label>
                  <label className="block text-sm font-medium">
                    One-time booth code
                    <input
                      required
                      inputMode="numeric"
                      pattern="[0-9]{10}"
                      maxLength={10}
                      autoComplete="one-time-code"
                      value={boothAccessCode}
                      onChange={(event) =>
                        setBoothAccessCode(
                          event.target.value.replace(/\D/g, '').slice(0, 10)
                        )
                      }
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-mono tracking-widest"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="block text-sm font-medium">
                    Email Address
                    <input
                      required
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Full Name
                    <input
                      required
                      autoComplete="name"
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Unique Voting Code
                    <input
                      required
                      inputMode="numeric"
                      pattern="[0-9]{8}"
                      maxLength={8}
                      autoComplete="one-time-code"
                      value={votingCode}
                      onChange={(event) =>
                        setVotingCode(
                          event.target.value.replace(/\D/g, '').slice(0, 8)
                        )
                      }
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-mono tracking-widest"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    {physicalBoothEnabled
                      ? 'Member / Admission Number'
                      : 'Member Number'}
                    <input
                      required
                      autoComplete="username"
                      value={membershipId}
                      onChange={(event) => setMembershipId(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Phone Number
                    <input
                      required
                      type="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5"
                    />
                  </label>
                </>
              )}
              <button
                type="submit"
                disabled={loading || (usingBoothCode && !physicalBoothAvailable)}
                className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
              >
                {loading ? 'Verifying…' : 'Enter election'}
              </button>
            </form>
          ) : (
            <section className="space-y-4">
              <p className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
                Welcome, {voter.name}. Cast one vote for each post. Your choices cannot be viewed alongside your identity.
              </p>
              <ol
                aria-label="Election post progress"
                className="grid gap-2 sm:grid-cols-2"
              >
                {election.posts.map((post, index) => {
                  const hasVoted = votedPostIds.includes(post.id);
                  const hasAbstained = abstainedPostIds.includes(post.id);
                  const hasSkipped = skippedPostIds.includes(post.id);
                  const isCurrent = index === currentPostIndex;
                  return (
                    <li
                      key={post.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-sm ${
                        hasVoted || hasAbstained
                          ? 'border-border bg-muted/50 opacity-55'
                          : isCurrent
                            ? 'border-primary bg-primary/10'
                            : 'border-border bg-card'
                      }`}
                    >
                      <span className="min-w-0 truncate font-medium">
                        {index + 1}. {post.name}
                      </span>
                      <span className="shrink-0 text-xs font-semibold">
                        {hasVoted ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                            <Check className="h-4 w-4" /> Completed
                          </span>
                        ) : hasAbstained ? (
                          'Abstained'
                        ) : hasSkipped ? (
                          'Skipped - You can still vote'
                        ) : isCurrent ? (
                          index === getNextUnansweredPostIndex(
                            election.posts,
                            votedPostIds,
                            abstainedPostIds,
                            skippedPostIds
                          ) ? 'Active' : 'Viewing'
                        ) : (
                          'Waiting'
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>

              {election.posts.every(
                (post) =>
                  votedPostIds.includes(post.id) ||
                  abstainedPostIds.includes(post.id)
              ) ? (
                <section className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5">
                  <h2 className="text-xl font-bold text-emerald-700 dark:text-emerald-300">
                    Voting completed successfully.
                  </h2>
                  {abstainedPostIds.length ? (
                    <p className="text-sm">
                      Abstained from:{' '}
                      {election.posts
                        .filter((post) => abstainedPostIds.includes(post.id))
                        .map((post) => post.name)
                        .join(', ')}
                    </p>
                  ) : (
                    <p className="text-sm">You voted for every post.</p>
                  )}
                  {receiptNumber ? (
                    <div className="overflow-hidden rounded-xl border border-blue-300 bg-white text-slate-900">
                      <div className="flex items-center gap-3 bg-blue-800 p-4 text-white">
                        <img src="/logo.jpeg" alt="" className="h-12 w-12 rounded-lg object-cover" />
                        <div><p className="text-xl font-bold">NimblyPolls</p><p className="text-sm">Voting receipt</p></div>
                      </div>
                      <div className="space-y-2 p-4">
                      <p className="text-xs font-semibold uppercase text-blue-700">Receipt code</p>
                      <p className="break-all text-2xl font-bold text-blue-900"><code>{receiptNumber}</code></p>
                      <p><strong>Election:</strong> {election.name}</p>
                      <p><strong>Date:</strong> {new Date(receiptIssuedAt).toLocaleDateString()}</p>
                      <p><strong>Time:</strong> {new Date(receiptIssuedAt).toLocaleTimeString()}</p>
                      <p><strong>Voter number:</strong> {voter?.membershipId || 'Not available'}</p>
                      <p className="text-xs text-slate-600">
                        This confirms participation only and does not show candidate choices.
                      </p>
                      <p className="font-semibold text-blue-800">Thank you for voting!</p>
                      <button
                        type="button"
                        onClick={downloadReceipt}
                        className="mt-3 rounded-lg border border-current px-3 py-2 text-sm font-semibold"
                      >
                        Download receipt PDF
                      </button>
                      </div>
                    </div>
                  ) : null}
                  {boothSessionEnded ? (
                    <button
                      type="button"
                      onClick={prepareNextBoothVoter}
                      className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
                    >
                      Prepare booth for next voter
                    </button>
                  ) : null}
                </section>
              ) : null}

              {!boothSessionEnded && election.posts[currentPostIndex] ? (
                (() => {
                  const post = election.posts[currentPostIndex];
                  const hasVoted = votedPostIds.includes(post.id);
                  const hasAbstained = abstainedPostIds.includes(post.id);
                  const hasSkipped = skippedPostIds.includes(post.id);
                  const nextUnansweredPostIndex = getNextUnansweredPostIndex(
                    election.posts,
                    votedPostIds,
                    abstainedPostIds,
                    skippedPostIds
                  );
                  const isPendingPost = currentPostIndex !== nextUnansweredPostIndex && !hasSkipped;
                  const candidateIndex = post.candidates.findIndex(
                    (candidate) => candidate.id === selectedCandidateId
                  );
                  const selectedCandidate = post.candidates[candidateIndex];
                  return (
                    <article
                      className={`rounded-2xl border border-border bg-card p-5 ${
                        hasVoted || hasAbstained ? 'opacity-55' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                            Post {currentPostIndex + 1} of {election.posts.length}
                          </p>
                          <h2 className="mt-1 text-xl font-bold">{post.name}</h2>
                        </div>
                        <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                          {hasVoted
                            ? 'Completed'
                            : hasAbstained
                              ? 'Abstained'
                              : hasSkipped
                                ? 'Skipped - You can still vote'
                              : isPendingPost
                                ? 'Waiting'
                                : 'Active post'}
                        </span>
                      </div>

                      {hasVoted || hasAbstained ? (
                        <p className="mt-4 text-sm text-muted-foreground">
                          {hasVoted
                            ? 'Your vote for this post has been recorded.'
                            : 'You abstained from this post. This decision is final.'}
                        </p>
                      ) : (
                        <>
                          {isPendingPost ? (
                            <p className="mt-4 text-sm text-muted-foreground">
                              Vote, abstain, or skip the earlier posts before voting for this post.
                            </p>
                          ) : null}
                          {selectedCandidate ? (
                            <CandidateColorFrame logoUrl={selectedCandidate.logoUrl} className="mx-auto mt-5 max-w-md">
                            <div className="rounded-xl bg-white p-4 text-slate-900 sm:p-6">
                              <button
                                type="button"
                                disabled={Boolean(busyPostId)}
                                onClick={() => setSelectedCandidateId('')}
                                className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-800 disabled:opacity-50"
                              >
                                <ChevronLeft className="h-4 w-4" />
                                All candidates
                              </button>
                              <div className="mt-4 text-center">
                                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                                  Online voting
                                </p>
                                <p className="mt-2 text-sm font-bold uppercase">Position vying for:</p>
                                <h3 className="mt-1 break-words text-2xl font-bold text-emerald-700">
                                  {post.name}
                                </h3>
                                <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-600">
                                  <ShieldCheck className="h-4 w-4" />
                                  Your vote is secure and confidential
                                </p>
                              </div>
                              <div className="mt-4 overflow-hidden rounded-xl border border-emerald-100 bg-white shadow-sm">
                                {selectedCandidate.photoUrl ? (
                                  <img
                                    src={selectedCandidate.photoUrl}
                                    alt={`${selectedCandidate.name} portrait`}
                                    className="h-56 w-full object-cover object-top sm:h-72"
                                  />
                                ) : (
                                  <div className="flex h-56 items-center justify-center bg-emerald-50 text-6xl font-bold text-emerald-700 sm:h-72">
                                    {selectedCandidate.name.slice(0, 1).toUpperCase()}
                                  </div>
                                )}
                                <div className="relative px-4 pb-4 pt-3 text-center">
                                  {selectedCandidate.logoUrl ? (
                                    <img
                                      src={selectedCandidate.logoUrl}
                                      alt={`${selectedCandidate.name} campaign logo`}
                                      className="absolute -top-8 right-3 h-16 w-16 rounded-full border-4 border-white bg-white object-contain shadow-md"
                                    />
                                  ) : null}
                                  <h4 className="break-words text-2xl font-bold text-slate-900">
                                    {selectedCandidate.name}
                                  </h4>
                                  {selectedCandidate.slogan ? (
                                    <p className="mt-2 break-words text-sm text-slate-600">
                                      “{selectedCandidate.slogan}”
                                    </p>
                                  ) : null}
                                  {selectedCandidate.branch ? (
                                    <p className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
                                      <MapPin className="h-4 w-4" />
                                      {selectedCandidate.branch}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                              <p className="mt-3 text-center text-xs text-slate-600">
                                Review your choice. Your vote is only recorded when you press the button below.
                              </p>
                              <button
                                type="button"
                                disabled={Boolean(busyPostId) || isPendingPost}
                                onClick={() => castVote(post, selectedCandidate.id)}
                                className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-900/20 transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <Check className="h-5 w-5" />
                                {busyCandidateId === selectedCandidate.id
                                  ? 'Recording…'
                                  : `Vote for ${selectedCandidate.name}`}
                              </button>
                              <div className="mt-3 grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  disabled={candidateIndex === 0 || Boolean(busyPostId)}
                                  onClick={() => setSelectedCandidateId(post.candidates[candidateIndex - 1].id)}
                                  className="inline-flex min-h-12 items-center justify-center gap-1 rounded-xl border border-emerald-700 px-2 py-2 text-xs font-bold text-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <ChevronLeft className="h-4 w-4" />
                                  Previous candidate
                                </button>
                                <button
                                  type="button"
                                  disabled={candidateIndex === post.candidates.length - 1 || Boolean(busyPostId)}
                                  onClick={() => setSelectedCandidateId(post.candidates[candidateIndex + 1].id)}
                                  className="inline-flex min-h-12 items-center justify-center gap-1 rounded-xl border border-emerald-700 px-2 py-2 text-xs font-bold text-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  Next candidate
                                  <ChevronRight className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                            </CandidateColorFrame>
                          ) : post.candidates.length ? (
                            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                              {post.candidates.map((candidate) => (
                                <CandidateColorFrame key={candidate.id} logoUrl={candidate.logoUrl}>
                                <button
                                  type="button"
                                  disabled={Boolean(busyPostId)}
                                  onClick={() => setSelectedCandidateId(candidate.id)}
                                  aria-label={`View ${candidate.name}`}
                                  className="h-full w-full overflow-hidden rounded-xl bg-white text-left text-slate-900 transition focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                                >
                                  <div className="grid grid-cols-2 gap-3 p-4">
                                    <div className="text-center">
                                      {candidate.photoUrl ? (
                                        <img
                                          src={candidate.photoUrl}
                                          alt={`${candidate.name} portrait`}
                                          className="mx-auto h-28 w-28 rounded-full border border-slate-200 object-cover"
                                        />
                                      ) : (
                                        <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-3xl font-bold text-slate-600">
                                          {candidate.name.slice(0, 1).toUpperCase()}
                                        </div>
                                      )}
                                      <h3 className="mt-3 break-words font-semibold">
                                        {candidate.name}
                                      </h3>
                                    </div>
                                    <div className="text-center">
                                      {candidate.logoUrl ? (
                                        <img
                                          src={candidate.logoUrl}
                                          alt={`${candidate.name} campaign logo`}
                                          className="mx-auto h-28 w-28 rounded-lg border border-slate-200 bg-white object-contain p-2"
                                        />
                                      ) : (
                                        <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs text-slate-600">
                                          No logo
                                        </div>
                                      )}
                                      <p className="mt-3 min-h-10 break-words text-sm text-slate-600">
                                        {candidate.slogan || 'No slogan provided'}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="border-t border-slate-200 px-4 py-3">
                                    <p className="text-center text-xs text-slate-600">
                                      Post: {post.name}
                                      {candidate.branch ? ` · ${candidate.branch}` : ''}
                                    </p>
                                    <span className="mt-3 block w-full rounded-lg bg-primary px-4 py-2.5 text-center text-sm font-semibold text-primary-foreground">
                                      View candidate
                                    </span>
                                  </div>
                                </button>
                                </CandidateColorFrame>
                              ))}
                            </div>
                          ) : (
                            <p role="alert" className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                              No candidates are approved for this post yet. Contact the election administrator.
                            </p>
                          )}
                        </>
                      )}

                      <div className="mt-5 flex flex-wrap justify-between gap-2 border-t border-border pt-4">
                        <button
                          type="button"
                          disabled={currentPostIndex === 0 || busyPostId === post.id}
                          onClick={moveToPreviousPost}
                          className="inline-flex items-center gap-1 rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50"
                        >
                          <ChevronLeft className="h-4 w-4" />
                          Previous
                        </button>
                        {!hasVoted && !hasAbstained ? (
                          <>
                            <button
                              type="button"
                              disabled={Boolean(busyPostId) || isPendingPost}
                              onClick={() => updatePost(post, 'skip')}
                              className="inline-flex items-center gap-1 rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50"
                            >
                              <SkipForward className="h-4 w-4" /> Skip
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyPostId) || isPendingPost}
                              onClick={() => updatePost(post, 'abstain')}
                              className="inline-flex items-center gap-1 rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50"
                            >
                              Abstain
                            </button>
                          </>
                        ) : null}
                        <button
                          type="button"
                          disabled={currentPostIndex >= election.posts.length - 1 || Boolean(busyPostId)}
                          onClick={moveToNextPost}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                        >
                          Next
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </article>
                  );
                })()
              ) : null}
            </section>
          )}
        </div>
      </main>
    </>
  );
}

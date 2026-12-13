'use client';

import { useCallback, useEffect, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { jsPDF } from 'jspdf';
import { Check, ChevronLeft, ChevronRight, SkipForward } from 'lucide-react';
import { getNextUnansweredPostIndex } from '@/lib/elections';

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

export default function VoterBallot({ electionId }) {
  const [membershipId, setMembershipId] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [votingCode, setVotingCode] = useState('');
  const [physicalBoothEnabled, setPhysicalBoothEnabled] = useState(false);
  const [physicalBoothAvailable, setPhysicalBoothAvailable] = useState(false);
  const [usingBoothCode, setUsingBoothCode] = useState(false);
  const [boothAccessCode, setBoothAccessCode] = useState('');
  const [boothSessionEnded, setBoothSessionEnded] = useState(false);
  const [voter, setVoter] = useState(null);
  const [election, setElection] = useState(null);
  const [votedPostIds, setVotedPostIds] = useState([]);
  const [abstainedPostIds, setAbstainedPostIds] = useState([]);
  const [currentPostIndex, setCurrentPostIndex] = useState(0);
  const [receiptNumber, setReceiptNumber] = useState('');
  const [receiptIssuedAt, setReceiptIssuedAt] = useState(null);
  const [loading, setLoading] = useState(false);
  const [restoringSession, setRestoringSession] = useState(true);
  const [busyPostId, setBusyPostId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const applySession = useCallback((data) => {
    setVoter(data.voter);
    setElection(data.election);
    setBoothSessionEnded(false);
    setVotedPostIds(data.votedPostIds || []);
    setAbstainedPostIds(data.abstainedPostIds || []);
    const firstUnansweredPostIndex = getNextUnansweredPostIndex(
      data.election?.posts,
      data.votedPostIds,
      data.abstainedPostIds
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
            body: JSON.stringify({ accessCode: boothAccessCode }),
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
      setPhone('');
      setVotingCode('');
      setBoothAccessCode('');
      setUsingBoothCode(false);
    } catch (verifyError) {
      setError(verifyError.message || 'Unable to verify voter.');
    } finally {
      setLoading(false);
    }
  };

  const applyProgress = (data) => {
    const nextVotedPostIds = data.votedPostIds || [];
    const nextAbstainedPostIds = data.abstainedPostIds || [];
    setVotedPostIds(nextVotedPostIds);
    setAbstainedPostIds(nextAbstainedPostIds);
    if (data.sessionEnded) setBoothSessionEnded(true);
    if (data.receiptNumber) {
      setReceiptNumber(data.receiptNumber);
      setReceiptIssuedAt(data.receiptIssuedAt);
    }
    const nextPostIndex = getNextUnansweredPostIndex(
      election.posts,
      nextVotedPostIds,
      nextAbstainedPostIds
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
    }
  };

  const skipPost = async (post) => {
    setBusyPostId(post.id);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/elections/${electionId}/votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: post.id,
          abstain: true,
        }),
      });
      const data = await responseData(response);
      setMessage(data.message);
      applyProgress(data);
    } catch (voteError) {
      if (voteError.status === 409) {
        await refreshProgressAfterConflict(voteError.message);
      } else {
        setError(voteError.message || 'Unable to record abstention.');
      }
      if (voteError.status === 401) {
        setVoter(null);
        setElection(null);
      }
    } finally {
      setBusyPostId('');
    }
  };

  const moveToPreviousPost = () =>
    setCurrentPostIndex((index) => Math.max(0, index - 1));

  const moveToNextPost = () =>
    setCurrentPostIndex((index) =>
      Math.min((election?.posts?.length || 1) - 1, index + 1)
    );

  const downloadReceipt = () => {
    if (!receiptNumber || !election) return;
    try {
      const doc = new jsPDF();
      doc.setFontSize(18);
      doc.text('Thank You, Your Vote Has Been Recorded', 20, 28);
      doc.setFontSize(12);
      doc.text(election.name, 20, 48);
      doc.text(`Secret Receipt Number: ${receiptNumber}`, 20, 68);
      doc.text(
        `Recorded: ${new Date(receiptIssuedAt).toLocaleString()}`,
        20,
        88
      );
      doc.setFontSize(10);
      doc.text(
        'This receipt proves participation only and does not include candidate choices.',
        20,
        110,
        { maxWidth: 170 }
      );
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
              {physicalBoothEnabled ? (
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
              {physicalBoothEnabled && !physicalBoothAvailable ? (
                <p className="text-sm text-muted-foreground">
                  Physical booth voting is available only while the election is open.
                </p>
              ) : null}
              {usingBoothCode ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Enter the one-time code issued by the election official. Use this
                    screen privately; officials cannot view your ballot selections.
                  </p>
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
                disabled={loading}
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
                  const hasSkipped = abstainedPostIds.includes(post.id);
                  const isCurrent = index === currentPostIndex;
                  return (
                    <li
                      key={post.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-sm ${
                        hasVoted || hasSkipped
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
                        ) : hasSkipped ? (
                          'Skipped'
                        ) : isCurrent ? (
                          'Active'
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
                      Not voted for:{' '}
                      {election.posts
                        .filter((post) => abstainedPostIds.includes(post.id))
                        .map((post) => post.name)
                        .join(', ')}
                    </p>
                  ) : (
                    <p className="text-sm">You voted for every post.</p>
                  )}
                  {receiptNumber ? (
                    <div className="rounded-lg border border-emerald-500/30 bg-background/70 p-4">
                      <p className="font-semibold">
                        Secret receipt: <code>{receiptNumber}</code>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        This confirms participation only and does not show candidate choices.
                      </p>
                      <button
                        type="button"
                        onClick={downloadReceipt}
                        className="mt-3 rounded-lg border border-current px-3 py-2 text-sm font-semibold"
                      >
                        Download receipt PDF
                      </button>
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

              {!election.posts.every(
                (post) =>
                  votedPostIds.includes(post.id) ||
                  abstainedPostIds.includes(post.id)
              ) && election.posts[currentPostIndex] ? (
                (() => {
                  const post = election.posts[currentPostIndex];
                  const hasVoted = votedPostIds.includes(post.id);
                  const hasSkipped = abstainedPostIds.includes(post.id);
                  return (
                    <article
                      className={`rounded-2xl border border-border bg-card p-5 ${
                        hasVoted || hasSkipped ? 'opacity-55' : ''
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
                            : hasSkipped
                              ? 'Skipped'
                              : 'Active post'}
                        </span>
                      </div>

                      {hasVoted || hasSkipped ? (
                        <p className="mt-4 text-sm text-muted-foreground">
                          {hasVoted
                            ? 'Your vote for this post has been recorded.'
                            : 'You skipped this post. No vote was recorded.'}
                        </p>
                      ) : (
                        <>
                          {post.candidates.length ? (
                            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                              {post.candidates.map((candidate) => (
                                <article
                                  key={candidate.id}
                                  className="overflow-hidden rounded-xl border border-border bg-background"
                                >
                                  <div className="grid grid-cols-2 gap-3 p-4">
                                    <div className="text-center">
                                      {candidate.photoUrl ? (
                                        <img
                                          src={candidate.photoUrl}
                                          alt={`${candidate.name} portrait`}
                                          className="mx-auto h-28 w-28 rounded-full border border-border object-cover"
                                        />
                                      ) : (
                                        <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-full border border-border bg-muted text-3xl font-bold text-muted-foreground">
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
                                          className="mx-auto h-28 w-28 rounded-lg border border-border bg-white object-contain p-2"
                                        />
                                      ) : (
                                        <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-lg border border-border bg-muted text-xs text-muted-foreground">
                                          No logo
                                        </div>
                                      )}
                                      <p className="mt-3 min-h-10 break-words text-sm text-muted-foreground">
                                        {candidate.slogan || 'No slogan provided'}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="border-t border-border px-4 py-3">
                                    <p className="text-center text-xs text-muted-foreground">
                                      Post: {post.name}
                                      {candidate.branch ? ` · ${candidate.branch}` : ''}
                                    </p>
                                    <button
                                      type="button"
                                      disabled={busyPostId === post.id}
                                      onClick={() => castVote(post, candidate.id)}
                                      className="mt-3 w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                                    >
                                      {busyPostId === post.id ? 'Recording…' : 'Vote'}
                                    </button>
                                  </div>
                                </article>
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
                        {hasVoted || hasSkipped ? (
                          <button
                            type="button"
                            disabled={currentPostIndex >= election.posts.length - 1}
                            onClick={moveToNextPost}
                            className="inline-flex items-center gap-1 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                          >
                            Next
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyPostId === post.id}
                            onClick={() => skipPost(post)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50"
                          >
                            <SkipForward className="h-4 w-4" />
                            {busyPostId === post.id ? 'Saving…' : 'Skip'}
                          </button>
                        )}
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

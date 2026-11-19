'use client';

import { useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { jsPDF } from 'jspdf';

async function responseData(response) {
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'The request could not be completed.');
  }
  return data;
}

export default function VoterBallot({ electionId }) {
  const [membershipId, setMembershipId] = useState('');
  const [votingCode, setVotingCode] = useState('');
  const [voter, setVoter] = useState(null);
  const [election, setElection] = useState(null);
  const [votedPostIds, setVotedPostIds] = useState([]);
  const [abstainedPostIds, setAbstainedPostIds] = useState([]);
  const [receiptNumber, setReceiptNumber] = useState('');
  const [receiptIssuedAt, setReceiptIssuedAt] = useState(null);
  const [choices, setChoices] = useState({});
  const [loading, setLoading] = useState(false);
  const [busyPostId, setBusyPostId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const verifyVoter = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(
        `/api/elections/${electionId}/voter-session`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ membershipId, votingCode }),
        }
      );
      const data = await responseData(response);
      setVoter(data.voter);
      setElection(data.election);
      setVotedPostIds(data.votedPostIds || []);
      setAbstainedPostIds(data.abstainedPostIds || []);
      setReceiptNumber(data.receiptNumber || '');
      setReceiptIssuedAt(data.receiptIssuedAt || null);
    } catch (verifyError) {
      setError(verifyError.message || 'Unable to verify voter.');
    } finally {
      setLoading(false);
    }
  };

  const castVote = async (post) => {
    const candidateId = choices[post.id];
    if (!candidateId) {
      setError('Select one candidate before casting your vote.');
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
          membershipId,
          votingCode,
          postId: post.id,
          candidateId,
        }),
      });
      const data = await responseData(response);
      setMessage(data.message);
      setVotedPostIds(data.votedPostIds || []);
      setAbstainedPostIds(data.abstainedPostIds || []);
      if (data.receiptNumber) {
        setReceiptNumber(data.receiptNumber);
        setReceiptIssuedAt(data.receiptIssuedAt);
      }
      setChoices((previous) => ({ ...previous, [post.id]: '' }));
    } catch (voteError) {
      setError(voteError.message || 'Unable to record your vote.');
    } finally {
      setBusyPostId('');
    }
  };

  const abstainFromPost = async (post) => {
    setBusyPostId(post.id);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/elections/${electionId}/votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          membershipId,
          votingCode,
          postId: post.id,
          abstain: true,
        }),
      });
      const data = await responseData(response);
      setMessage(data.message);
      setVotedPostIds(data.votedPostIds || []);
      setAbstainedPostIds(data.abstainedPostIds || []);
      if (data.receiptNumber) {
        setReceiptNumber(data.receiptNumber);
        setReceiptIssuedAt(data.receiptIssuedAt);
      }
    } catch (voteError) {
      setError(voteError.message || 'Unable to record abstention.');
    } finally {
      setBusyPostId('');
    }
  };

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

          {!voter ? (
            <form
              onSubmit={verifyVoter}
              className="space-y-4 rounded-2xl border border-border bg-card p-6"
            >
              <label className="block text-sm font-medium">
                Member No
                <input
                  required
                  autoComplete="username"
                  value={membershipId}
                  onChange={(event) => setMembershipId(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5"
                />
              </label>
              <label className="block text-sm font-medium">
                8-digit voter voting code
                <input
                  required
                  inputMode="numeric"
                  pattern="[0-9]{8}"
                  maxLength={8}
                  autoComplete="one-time-code"
                  value={votingCode}
                  onChange={(event) =>
                    setVotingCode(event.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-mono tracking-widest"
                />
              </label>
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
              {election.posts.map((post) => {
                const hasVoted = votedPostIds.includes(post.id);
                const hasAbstained = abstainedPostIds.includes(post.id);
                return (
                  <article
                    key={post.id}
                    className="rounded-2xl border border-border bg-card p-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-lg font-semibold">{post.name}</h2>
                      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {hasVoted
                          ? 'Vote recorded'
                          : hasAbstained
                            ? 'Abstained'
                            : 'Not yet submitted'}
                      </span>
                    </div>
                    {hasVoted || hasAbstained ? (
                      <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-300">
                        {hasAbstained
                          ? 'Your abstention for this post was recorded.'
                          : 'Your ballot for this post was recorded.'}
                      </p>
                    ) : (
                      <>
                        <div className="mt-3 space-y-2">
                          {post.candidates.map((candidate) => (
                            <label
                              key={candidate.id}
                              className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-sm hover:bg-muted"
                            >
                              <input
                                type="radio"
                                name={`post-${post.id}`}
                                value={candidate.id}
                                checked={choices[post.id] === candidate.id}
                                onChange={() =>
                                  setChoices((previous) => ({
                                    ...previous,
                                    [post.id]: candidate.id,
                                  }))
                                }
                              />
                              {candidate.name}
                            </label>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={busyPostId === post.id}
                          onClick={() => castVote(post)}
                          className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                        >
                          {busyPostId === post.id ? 'Recording…' : 'Cast vote'}
                        </button>
                        <button
                          type="button"
                          disabled={busyPostId === post.id}
                          onClick={() => abstainFromPost(post)}
                          className="ml-2 mt-4 rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-60"
                        >
                          Abstain / skip this post
                        </button>
                      </>
                    )}
                  </article>
                );
              })}
              {receiptNumber ? (
                <section className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-700 dark:text-emerald-300">
                  <p className="font-semibold">
                    Thank You, Your Vote Has Been Recorded
                  </p>
                  <p className="mt-2 text-sm">
                    Secret receipt: <code>{receiptNumber}</code>
                  </p>
                  <p className="mt-1 text-xs">
                    This receipt confirms participation only and does not show
                    candidate choices.
                  </p>
                  <button
                    type="button"
                    onClick={downloadReceipt}
                    className="mt-3 rounded-lg border border-current px-3 py-2 text-sm font-semibold"
                  >
                    Download receipt PDF
                  </button>
                </section>
              ) : null}
              {!receiptNumber &&
              election.posts.every(
                (post) =>
                  votedPostIds.includes(post.id) ||
                  abstainedPostIds.includes(post.id)
              ) ? (
                <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                  Your responses are being finalized. Re-enter your Member No
                  and code to retrieve your receipt.
                </p>
              ) : null}
            </section>
          )}
        </div>
      </main>
    </>
  );
}

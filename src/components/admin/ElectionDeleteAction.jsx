'use client';

import { useState } from 'react';

async function readResponse(response) {
  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Unable to complete this request.');
  }
  return data;
}

export default function ElectionDeleteAction({
  electionId,
  electionName,
  isEnded = false,
  onDeleted,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function sendCode() {
    setBusy('send');
    setError('');
    try {
      await readResponse(
        await fetch(`/api/elections/${electionId}/delete-otp`, { method: 'POST' })
      );
      setCodeSent(true);
      setCode('');
    } catch (requestError) {
      setError(requestError.message || 'Unable to send the deletion OTP.');
    } finally {
      setBusy('');
    }
  }

  async function deleteElection() {
    setBusy('delete');
    setError('');
    try {
      await readResponse(
        await fetch(`/api/elections/${electionId}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ otp: code }),
        })
      );
      await onDeleted();
      setIsOpen(false);
      setCodeSent(false);
      setCode('');
    } catch (deleteError) {
      setError(deleteError.message || 'Unable to delete election.');
    } finally {
      setBusy('');
    }
  }

  function closeDialog() {
    if (busy) return;
    setIsOpen(false);
    setCodeSent(false);
    setCode('');
    setError('');
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setIsOpen(true);
          setError('');
        }}
        className="rounded-lg border border-destructive/40 px-3 py-2 text-sm font-medium text-destructive hover:bg-destructive/5"
      >
        Delete election
      </button>
      {isOpen ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={`delete-election-${electionId}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-5 shadow-xl">
            <h2 id={`delete-election-${electionId}`} className="text-lg font-semibold">
              Delete {electionName}?
            </h2>
            <p className="text-sm text-muted-foreground">
              A one-time code will be emailed to your signed-in account. It expires
              after 30 minutes. This permanently deletes the election and all linked
              ballots, reports, payments, audit records, and branch accounts.
              {isEnded ? ' Only a Super Admin can delete an ended election.' : ''}
            </p>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            {codeSent ? (
              <>
                <p className="text-sm text-emerald-700 dark:text-emerald-400">
                  A deletion code was emailed to your account.
                </p>
                <label className="block text-sm">
                  Six-digit email code
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(event) =>
                      setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono"
                  />
                </label>
              </>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeDialog}
                disabled={Boolean(busy)}
                className="rounded-lg border border-border px-3 py-2 text-sm"
              >
                Cancel
              </button>
              {!codeSent ? (
                <button
                  type="button"
                  onClick={sendCode}
                  disabled={Boolean(busy)}
                  className="rounded-lg border border-border px-3 py-2 text-sm font-medium disabled:opacity-60"
                >
                  {busy === 'send' ? 'Sending code…' : 'Email deletion code'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={sendCode}
                    disabled={Boolean(busy)}
                    className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-60"
                  >
                    {busy === 'send' ? 'Sending…' : 'Resend code'}
                  </button>
                  <button
                    type="button"
                    onClick={deleteElection}
                    disabled={Boolean(busy) || code.length !== 6}
                    className="rounded-lg bg-destructive px-3 py-2 text-sm font-semibold text-destructive-foreground disabled:opacity-60"
                  >
                    {busy === 'delete' ? 'Deleting…' : 'Verify and delete'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

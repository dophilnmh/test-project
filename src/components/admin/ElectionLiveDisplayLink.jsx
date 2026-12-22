'use client';

import { useState } from 'react';

export default function ElectionLiveDisplayLink({ election }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function createLink() {
    setBusy(true);
    setError('');
    setUrl('');
    try {
      const response = await fetch(`/api/elections/${election._id}/live-display`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to create the display link.');
      setUrl(`${window.location.origin}/elections/${election._id}/live-display#${data.token}`);
    } catch (linkError) {
      setError(linkError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-5">
      <h2 className="text-xl font-bold">Big Screen View · {election.electionName}</h2>
      <p className="text-sm text-muted-foreground">Anyone with this link can see live vote counts. Branch Admin links show only their branch. Links expire after seven days.</p>
      <button type="button" disabled={busy} onClick={createLink} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
        {busy ? 'Creating link…' : 'Create display link'}
      </button>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {url ? (
        <div className="space-y-2">
          <label className="block text-sm">Shareable link
            <input readOnly value={url} onFocus={(event) => event.target.select()} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
          </label>
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-semibold text-primary underline">Open Big Screen View</a>
        </div>
      ) : null}
    </section>
  );
}

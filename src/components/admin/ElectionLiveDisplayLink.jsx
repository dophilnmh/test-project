'use client';

import { useState } from 'react';

export default function ElectionLiveDisplayLink({ election }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [venue, setVenue] = useState(election.venue || '');
  const [savingVenue, setSavingVenue] = useState(false);
  const [venueMessage, setVenueMessage] = useState('');

  async function saveVenue(event) {
    event.preventDefault();
    setSavingVenue(true);
    setVenueMessage('');
    try {
      const response = await fetch(`/api/elections/${election._id}/live-display`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ venue }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to save the venue.');
      setVenue(data.venue);
      election.venue = data.venue;
      setVenueMessage('Venue saved. Open displays update within a few seconds.');
    } catch (venueError) {
      setVenueMessage(venueError.message);
    } finally {
      setSavingVenue(false);
    }
  }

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
            {election.branchName ? null : (
              <form onSubmit={saveVenue} className="flex flex-wrap items-end gap-2">
                <label className="block min-w-0 flex-1 text-sm">Venue shown on the big screen (optional)
                  <input value={venue} maxLength={120} onChange={(event) => setVenue(event.target.value)} placeholder="e.g. Main Hall" className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
                </label>
                <button type="submit" disabled={savingVenue} className="rounded-lg border border-input px-4 py-2 text-sm font-semibold disabled:opacity-60">
                  {savingVenue ? 'Saving…' : 'Save venue'}
                </button>
                {venueMessage ? <p role="status" className="w-full text-sm text-muted-foreground">{venueMessage}</p> : null}
              </form>
            )}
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

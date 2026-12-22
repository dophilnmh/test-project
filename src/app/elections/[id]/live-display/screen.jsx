'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useLogoColor } from '@/components/ui/CandidateColorFrame';

function CandidateRow({ candidate, maxVotes }) {
  const { color, failed } = useLogoColor(candidate.logoUrl);
  const highlight = color || '#64748b';
  return (
    <motion.div layout transition={{ type: 'spring', stiffness: 180, damping: 22 }} className="relative overflow-hidden rounded-xl border-2 bg-slate-950/85" style={{ borderColor: highlight, boxShadow: `0 0 18px ${highlight}88` }}>
      <div className="absolute inset-y-0 left-0 opacity-30 transition-all duration-1000" style={{ backgroundColor: highlight, width: `${maxVotes ? candidate.votes * 100 / maxVotes : 0}%` }} />
      <div className="relative flex items-center gap-4 p-3">
        {candidate.photoUrl ? <img src={candidate.photoUrl} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" /> : <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-slate-700 text-3xl">{candidate.name.slice(0, 1)}</div>}
        <div className="min-w-0 flex-1">
          <p className="break-words text-2xl font-bold">{candidate.name}</p>
          <p className="text-lg text-slate-200">{candidate.branch || 'Branch not listed'}</p>
          {failed ? <p className="text-xs text-slate-300">Logo colour unavailable</p> : null}
        </div>
        {candidate.logoUrl ? <img src={candidate.logoUrl} alt="" className="h-16 w-16 shrink-0 rounded-lg bg-white object-contain p-1" /> : null}
        <strong className="min-w-16 text-right text-4xl tabular-nums">{candidate.votes.toLocaleString()}</strong>
      </div>
    </motion.div>
  );
}

function remaining(endAt, now) {
  if (!endAt) return 'Not scheduled';
  const end = new Date(endAt).getTime();
  if (!Number.isFinite(end)) return 'Not scheduled';
  const seconds = Math.max(0, Math.floor((end - now) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds % 86400 / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  return `${days ? `${days}d ` : ''}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function LiveDisplay({ electionId }) {
  const [display, setDisplay] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(0);
  const [fullscreenError, setFullscreenError] = useState('');
  const listRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const token = window.location.hash.slice(1);
      if (!token) throw new Error('This display link is missing its access token.');
      const response = await fetch(`/api/elections/${electionId}/live-display`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await response.json();
      if ([401, 403, 404].includes(response.status)) setDisplay(null);
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load the display.');
      setDisplay(data.display);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [electionId]);

  useEffect(() => {
    load();
    const refresh = window.setInterval(load, 30_000);
    setNow(Date.now());
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearInterval(refresh); window.clearInterval(clock); };
  }, [load]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = window.setInterval(() => {
      const list = listRef.current;
      if (!list || list.scrollHeight <= list.clientHeight) return;
      if (list.scrollTop + list.clientHeight >= list.scrollHeight - 1) list.scrollTop = 0;
      else list.scrollTop += 1;
    }, 60);
    return () => window.clearInterval(timer);
  }, []);

  async function enterFullscreen() {
    try {
      await document.documentElement.requestFullscreen();
      setFullscreenError('');
    } catch {
      setFullscreenError('Fullscreen could not be opened. Use your browser’s fullscreen control.');
    }
  }

  return (
    <main className="flex h-screen flex-col overflow-hidden bg-gradient-to-br from-slate-950 via-blue-950 to-indigo-950 p-4 text-white sm:p-6">
      <header className="shrink-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="animate-pulse text-lg font-bold uppercase tracking-[0.3em] text-cyan-300">Live election display</p>
            <h1 className="text-4xl font-black tracking-tight sm:text-5xl">{display?.electionName || 'Election progress'}</h1>
            {display?.branch ? <p className="mt-1 text-xl text-cyan-100">Branch: {display.branch}</p> : null}
          </div>
          <button type="button" onClick={enterFullscreen} className="rounded-xl border border-cyan-400 px-4 py-2 text-lg font-semibold">Enter fullscreen</button>
        </div>
        {fullscreenError ? <p role="alert" className="mt-2 text-amber-200">{fullscreenError}</p> : null}
        {error ? <p role="alert" className="mt-2 rounded-lg bg-red-950 p-2 text-lg text-red-100">{error}{display ? ' Display may be out of date.' : ''}</p> : null}
        {display ? (
          <div className="my-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ['Registered', display.registered.toLocaleString()],
              ['Votes cast', display.votesCast.toLocaleString()],
              ['Turnout', `${display.turnout}%`],
              ['Time remaining', now ? remaining(display.electionEndAt, now) : '—'],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-cyan-400/40 bg-slate-900/80 p-3 shadow-[0_0_20px_rgba(34,211,238,0.2)]">
                <p className="text-base font-semibold uppercase tracking-wide text-cyan-200">{label}</p>
                <p className="text-3xl font-black tabular-nums sm:text-4xl">{value}</p>
              </div>
            ))}
          </div>
        ) : !error ? <p className="mt-6 text-2xl">Loading live election progress…</p> : null}
      </header>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-6 pb-6 xl:grid-cols-2">
          {(display?.posts || []).map((post) => (
            <section key={post.id} className="rounded-2xl border border-white/15 bg-slate-900/55 p-4">
              <h2 className="mb-4 text-3xl font-black text-cyan-200">{post.name}</h2>
              <div className="space-y-3">
                {post.candidates.map((candidate) => (
                  <CandidateRow key={candidate.id} candidate={candidate} maxVotes={post.candidates[0]?.votes || 0} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}

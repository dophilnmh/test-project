'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useLogoColor } from '@/components/ui/CandidateColorFrame';
import { liveDisplayLeaders } from '@/lib/electionLiveDisplay';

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

function LiveBoardCandidate({ candidate }) {
  const { color } = useLogoColor(candidate.logoUrl);
  return (
    <div className="live-board-candidate flex items-center justify-between gap-2 rounded-md border px-2 py-1" style={{ '--candidate-color': color || '#64748b', borderColor: color || '#64748b' }}>
      <span className="truncate">{candidate.name}</span>
      <strong className="tabular-nums">{candidate.votes.toLocaleString()}</strong>
    </div>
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
  const [showFinal, setShowFinal] = useState(false);
  const [boardScale, setBoardScale] = useState(1);
  const listRef = useRef(null);
  const boardRef = useRef(null);
  const boardContentRef = useRef(null);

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
      setDisplay(null);
      setError(loadError.message);
    }
  }, [electionId]);

  useEffect(() => {
    load();
    const refresh = window.setInterval(load, 3_000);
    setNow(Date.now());
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearInterval(refresh); window.clearInterval(clock); };
  }, [load]);

  useEffect(() => {
    if (display?.status !== 'live' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = window.setInterval(() => {
      const list = listRef.current;
      if (!list || list.scrollHeight <= list.clientHeight) return;
      if (list.scrollTop + list.clientHeight >= list.scrollHeight - 1) list.scrollTop = 0;
      else list.scrollTop += 1;
    }, 60);
    return () => window.clearInterval(timer);
  }, [display?.status]);

  useEffect(() => {
    const board = boardRef.current;
    const content = boardContentRef.current;
    if (!board || !content) return undefined;
    const resize = () => setBoardScale(Math.min(1, board.clientHeight / Math.max(1, content.scrollHeight)));
    const observer = new ResizeObserver(resize);
    observer.observe(board);
    observer.observe(content);
    resize();
    return () => observer.disconnect();
  }, [display?.posts, display?.status]);

  useEffect(() => {
    if (display?.status !== 'ended') {
      setShowFinal(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setShowFinal(true), 5000);
    return () => window.clearTimeout(timer);
  }, [display?.status]);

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
        {error ? <p role="alert" className="mt-2 rounded-lg bg-red-950 p-2 text-lg text-red-100">{error} Live information is unavailable; retrying.</p> : null}
        {display && (display.status === 'live' || display.status === 'upcoming') ? (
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
      {display?.status === 'stopped' ? (
        <div className="flex flex-1 items-center justify-center text-center"><h2 className="text-6xl font-black text-red-400 sm:text-8xl">ELECTION STOPPED</h2></div>
      ) : display?.status === 'ended' ? (
        !showFinal ? <div className="flex flex-1 items-center justify-center text-center"><h2 className="text-6xl font-black text-cyan-200 sm:text-8xl">ELECTION ENDED</h2></div> :
          <div className="min-h-0 flex-1 overflow-y-auto">
            <h2 className="mb-4 text-4xl font-black text-cyan-200">{display.branch ? 'Final branch results' : 'Final results'}</h2>
            <div className="grid gap-4 xl:grid-cols-2">
              {display.posts.map((post) => {
                const leaders = liveDisplayLeaders(post.candidates);
                return <section key={post.id} className="rounded-xl border border-cyan-400/40 bg-slate-900 p-4">
                  <h3 className="text-2xl font-bold">{post.name}</h3>
                  <p className="mt-2 text-xl font-bold text-cyan-200">{leaders.length > 1 ? 'TIE' : leaders.length ? 'WINNER' : 'No votes cast'}</p>
                  {leaders.map((candidate) => <p key={candidate.id} className="text-xl">{candidate.name} · {candidate.branch || 'Branch not listed'} · {candidate.votes.toLocaleString()} votes</p>)}
                </section>;
              })}
            </div>
          </div>
      ) : display?.status === 'upcoming' ? (
        <div className="flex flex-1 items-center justify-center text-center text-5xl font-black">ELECTION NOT STARTED</div>
      ) : display ? <>
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-cyan-400/40 bg-slate-900/70 p-3">
        <h2 className="mb-2 text-xl font-bold text-cyan-200">Live scoreboard</h2>
        <div ref={boardRef} className="min-h-0 flex-1 overflow-hidden">
        <div ref={boardContentRef} className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2 text-sm" style={{ transform: `scale(${boardScale})`, transformOrigin: 'top left' }}>
          {display.posts.map((post) => <div key={post.id}><h3 className="font-bold">{post.name}</h3><div className="space-y-1">{post.candidates.map((candidate) => <LiveBoardCandidate key={candidate.id} candidate={candidate} />)}</div></div>)}
        </div>
        </div>
      </section>
      <div ref={listRef} className="mt-3 min-h-0 h-1/3 overflow-y-auto">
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
      </> : null}
        <style jsx>{`
          @media (prefers-reduced-motion: no-preference) {
            :global(.live-board-candidate) { animation: board-pulse 1.5s ease-in-out infinite alternate; }
            @keyframes board-pulse { from { box-shadow: 0 0 2px var(--candidate-color); } to { box-shadow: 0 0 15px var(--candidate-color); background: color-mix(in srgb, var(--candidate-color) 35%, transparent); } }
          }
        `}</style>
    </main>
  );
}

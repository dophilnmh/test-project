'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Radio } from 'lucide-react';
import { useLogoColor } from '@/components/ui/CandidateColorFrame';
import { liveDisplayLeaders } from '@/lib/electionLiveDisplay';
import { startLiveDisplaySound } from '@/lib/electionLiveDisplaySound';

function LiveBoardCandidate({ candidate }) {
  const { color } = useLogoColor(candidate.logoUrl);
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border-l-4 bg-slate-800 px-3 py-2" style={{ borderColor: color || '#64748b' }}>
      <span className="min-w-0 break-words">{candidate.name}</span>
      <strong className="tabular-nums">{candidate.votes.toLocaleString()}</strong>
    </div>
  );
}

function AllCandidateResults({ posts }) {
  return (
    <aside aria-label="All candidate results" tabIndex={0} className="min-h-0 overflow-y-auto rounded-xl border border-cyan-400/40 bg-slate-900 p-4">
      <h2 className="mb-4 text-3xl font-black text-cyan-200">All candidate results</h2>
      {posts.map((post) => (
        <section key={post.id} className="mb-5">
          <h3 className="mb-2 text-2xl font-bold">{post.name}</h3>
          <table className="w-full text-left text-lg">
            <thead><tr className="text-cyan-200"><th scope="col">Candidate</th><th scope="col" className="text-right">Votes</th></tr></thead>
            <tbody>{post.candidates.map((candidate) => (
              <tr key={candidate.id} className="border-t border-slate-700">
                <td className="break-words py-2 pr-2">{candidate.name}{candidate.branch ? <span className="block text-sm text-slate-300">{candidate.branch}</span> : null}</td>
                <td className="py-2 text-right font-bold tabular-nums">{candidate.votes.toLocaleString()}</td>
              </tr>
            ))}</tbody>
          </table>
          {!post.candidates.length ? <p className="text-slate-300">No candidates.</p> : null}
        </section>
      ))}
    </aside>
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
  const [serverOffset, setServerOffset] = useState(0);
  const [fullscreenError, setFullscreenError] = useState('');
  const [showFinal, setShowFinal] = useState(false);
  const [boardScale, setBoardScale] = useState(1);
  const [soundStatus, setSoundStatus] = useState('off');
  const boardRef = useRef(null);
  const boardContentRef = useRef(null);
  const audioRef = useRef(null);
  const endAtRef = useRef(null);
  const serverOffsetRef = useRef(0);
  const requestRef = useRef(0);
  const acceptedRequestRef = useRef(0);
  const endTime = display?.electionEndAt ? new Date(display.electionEndAt).getTime() : NaN;
  const isLive = display?.status === 'live' && (!Number.isFinite(endTime) || !now || now + serverOffset < endTime);

  const load = useCallback(async () => {
    const requestNumber = ++requestRef.current;
    try {
      const token = window.location.hash.slice(1);
      if (!token) throw new Error('This display link is missing its access token.');
      const response = await fetch(`/api/elections/${electionId}/live-display`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await response.json();
      if (requestNumber <= acceptedRequestRef.current) return;
      if ([401, 403, 404].includes(response.status)) setDisplay(null);
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load the display.');
      acceptedRequestRef.current = requestNumber;
      const serverTime = new Date(data.display.serverTime).getTime();
      if (Number.isFinite(serverTime)) setServerOffset(serverTime - Date.now());
      setDisplay(data.display);
      setError('');
    } catch (loadError) {
      if (requestNumber <= acceptedRequestRef.current) return;
      acceptedRequestRef.current = requestNumber;
      setDisplay(null);
      setError(loadError.message);
    }
  }, [electionId]);

  useEffect(() => {
    load();
    const refresh = window.setInterval(load, 3_000);
    setNow(Date.now());
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      requestRef.current += 1;
      acceptedRequestRef.current = requestRef.current;
      window.clearInterval(refresh);
      window.clearInterval(clock);
    };
  }, [load]);

  useEffect(() => {
    endAtRef.current = display?.electionEndAt;
    serverOffsetRef.current = serverOffset;
  }, [display?.electionEndAt, serverOffset]);

  useEffect(() => {
    if (!isLive) return undefined;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      setSoundStatus('unavailable');
      return undefined;
    }

    let audio;
    try {
      audio = new AudioContextClass();
    } catch (soundError) {
      console.error('Unable to initialize live display sound:', soundError);
      setSoundStatus('unavailable');
      return undefined;
    }
    const sound = startLiveDisplaySound(
      audio,
      () => endAtRef.current,
      () => Date.now() + serverOffsetRef.current,
      setSoundStatus
    );
    audioRef.current = sound;
    return () => {
      audioRef.current = null;
      sound.stop().catch((soundError) => console.error('Unable to close live display sound:', soundError));
    };
  }, [isLive]);

  async function enableSound() {
    try {
      const sound = audioRef.current;
      if (!sound) throw new Error('Audio is unavailable.');
      await sound.enable();
    } catch (soundError) {
      console.error('Unable to enable live display sound:', soundError);
      setSoundStatus('unavailable');
    }
  }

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
            <p className="text-lg font-bold uppercase tracking-[0.3em] text-cyan-300">Live election display</p>
            <h1 className="text-4xl font-black tracking-tight sm:text-5xl">{display?.electionName || 'Election progress'}</h1>
            {display?.branch ? <p className="mt-1 text-xl text-cyan-100">Branch: {display.branch}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {isLive ? (
              <span className="flex items-center gap-2 rounded-full border border-red-500 bg-red-950/80 px-4 py-2 text-xl font-black tracking-widest text-red-400 shadow-[0_0_22px_rgba(239,68,68,0.8)]" aria-label="Election live">
                <Radio aria-hidden="true" className="motion-safe:animate-pulse" /> LIVE
              </span>
            ) : null}
            {isLive && soundStatus === 'blocked' ? (
              <button type="button" onClick={enableSound} className="rounded-xl border border-cyan-400 px-4 py-2 text-lg font-semibold">Enable sound</button>
            ) : null}
            <button type="button" onClick={enterFullscreen} className="rounded-xl border border-cyan-400 px-4 py-2 text-lg font-semibold">Enter fullscreen</button>
          </div>
        </div>
        {isLive && soundStatus === 'unavailable' ? <p role="alert" className="mt-2 text-amber-200">Live display sound is unavailable on this device.</p> : null}
        {fullscreenError ? <p role="alert" className="mt-2 text-amber-200">{fullscreenError}</p> : null}
        {error ? <p role="alert" className="mt-2 rounded-lg bg-red-950 p-2 text-lg text-red-100">{error} Live information is unavailable; retrying.</p> : null}
        {display && (display.status === 'live' || display.status === 'upcoming') ? (
          <div className="my-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ['Registered', display.registered.toLocaleString()],
              ['Votes cast', display.votesCast.toLocaleString()],
              ['Turnout', `${display.turnout}%`],
              ['Time remaining', now ? remaining(display.electionEndAt, now + serverOffset) : '—'],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-cyan-400/40 bg-slate-900/80 p-3 shadow-[0_0_20px_rgba(34,211,238,0.2)]">
                <p className="text-base font-semibold uppercase tracking-wide text-cyan-200">{label}</p>
                <p className="text-3xl font-black tabular-nums sm:text-4xl">{value}</p>
              </div>
            ))}
          </div>
        ) : !display && !error ? <p className="mt-6 text-2xl">Loading live election progress…</p> : null}
      </header>
      {display?.status === 'stopped' ? (
        display.finalResultsAvailable ? (
          <div className="grid min-h-0 flex-1 grid-rows-2 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)] lg:grid-rows-1">
            <div className="flex flex-1 items-center justify-center text-center"><h2 className="text-6xl font-black text-red-400 sm:text-8xl">ELECTION STOPPED</h2></div>
            <AllCandidateResults posts={display.posts} />
          </div>
        ) : <div className="flex flex-1 items-center justify-center text-center"><h2 className="text-6xl font-black text-red-400 sm:text-8xl">ELECTION STOPPED</h2></div>
      ) : display?.status === 'ended' ? (
        !showFinal ? <div className="flex flex-1 items-center justify-center text-center"><h2 className="text-6xl font-black text-cyan-200 sm:text-8xl">ELECTION ENDED</h2></div> :
          <div className="grid min-h-0 flex-1 grid-rows-2 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)] lg:grid-rows-1">
          <div className="min-h-0 overflow-y-auto">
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
          <AllCandidateResults posts={display.posts} />
          </div>
      ) : display?.status === 'upcoming' ? (
        <div className="flex flex-1 items-center justify-center text-center text-5xl font-black">ELECTION NOT STARTED</div>
      ) : display ? (
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-cyan-400/40 bg-slate-900/70 p-3">
        <h2 className="mb-2 text-xl font-bold text-cyan-200">Live scoreboard</h2>
        <div ref={boardRef} className="min-h-0 flex-1 overflow-hidden">
        <div ref={boardContentRef} className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2 text-sm" style={{ transform: `scale(${boardScale})`, transformOrigin: 'top left' }}>
          {display.posts.map((post) => <div key={post.id}><h3 className="mb-2 font-bold text-cyan-100">{post.name}</h3><div className="space-y-1">{post.candidates.map((candidate) => <LiveBoardCandidate key={candidate.id} candidate={candidate} />)}</div></div>)}
        </div>
        </div>
      </section>
      ) : null}
    </main>
  );
}

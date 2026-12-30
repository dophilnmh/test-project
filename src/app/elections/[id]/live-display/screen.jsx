'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Info, Maximize, Percent, Radio, Trophy, Users, Vote } from 'lucide-react';
import { SYSTEM_BRAND } from '@/lib/systemBrand';
import { advanceLiveDisplayScroll, liveDisplayLeaders, liveDisplayPercentage } from '@/lib/electionLiveDisplay';
import { startLiveDisplaySound } from '@/lib/electionLiveDisplaySound';
import { Leaderboard, StatisticsBar } from './leaderboard';
import styles from './screen.module.css';

function CandidatePhoto({ candidate, large = false }) {
  const [failedUrl, setFailedUrl] = useState('');
  const showPhoto = candidate.photoUrl && candidate.photoUrl !== failedUrl;
  return (
    <div className={large ? styles.winnerPhoto : styles.candidatePhoto}>
      {showPhoto ? (
        <img src={candidate.photoUrl} alt="" onError={() => setFailedUrl(candidate.photoUrl)} />
      ) : (
        <span aria-hidden="true">{candidate.name.slice(0, 1).toUpperCase()}</span>
      )}
    </div>
  );
}

function WinnerCard({ post }) {
  const leaders = liveDisplayLeaders(post.candidates);
  const tied = leaders.length > 1;
  return (
    <article className={styles.winnerCard}>
      <h3 className={styles.positionTitle}>{post.name}</h3>
      {leaders.length ? (
        <div className={`${styles.winnerPeople} ${tied ? styles.tiedPeople : ''}`}>
          {leaders.map((candidate) => (
            <div className={styles.winnerPerson} key={candidate.id}>
              <CandidatePhoto candidate={candidate} large />
              <div className={styles.winnerBadge}>{tied ? 'TIE' : 'WINNER'}</div>
              <p className={styles.winnerName}>{candidate.name}</p>
              {candidate.branch ? <p className={styles.winnerBranch}>{candidate.branch}</p> : null}
              <p className={styles.winnerVotes}><Vote aria-hidden="true" /> <strong>{candidate.votes.toLocaleString()}</strong> <span>votes</span></p>
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.noWinner}>No votes recorded</div>
      )}
    </article>
  );
}

function VotingScene() {
  const crowd = Array.from({ length: 27 }, (_, i) => ({
    x: 10 + i * 38,
    h: 44 + ((i * 37) % 5) * 9,
    arm: i % 3 === 0,
  }));
  const windows = Array.from({ length: 5 }, (_, row) => Array.from({ length: 9 }, (_, col) => ({ row, col })));
  return (
    <svg className={styles.scene} viewBox="0 0 1000 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="sceneGlow" cx="50%" cy="38%" r="65%">
          <stop offset="0" stopColor="#1b7cf0" />
          <stop offset=".5" stopColor="#0a4fb8" />
          <stop offset="1" stopColor="#041a4a" />
        </radialGradient>
        <linearGradient id="boxFront" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#b9cdea" />
        </linearGradient>
        <linearGradient id="skin" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8a5232" />
          <stop offset="1" stopColor="#5b311a" />
        </linearGradient>
        <linearGradient id="fadeBottom" x1="0" y1="0" x2="0" y2="1">
          <stop offset=".55" stopColor="#031a4a" stopOpacity="0" />
          <stop offset="1" stopColor="#031a4a" stopOpacity=".85" />
        </linearGradient>
      </defs>
      <rect width="1000" height="560" fill="url(#sceneGlow)" />
      <g opacity=".26" fill="#cfe4ff">
        <rect x="640" y="140" width="330" height="330" />
        <rect x="600" y="230" width="60" height="240" />
        <rect x="610" y="120" width="360" height="26" />
        {windows.flatMap((row) => row.map(({ row: r, col }) => (
          <rect key={`${r}-${col}`} x={660 + col * 34} y={170 + r * 58} width="20" height="32" fill="#0a3a86" />
        )))}
      </g>
      <g opacity=".5" fill="none" strokeLinecap="round">
        <path d="M-20 150 C150 40 330 10 560 20" stroke="#ffd344" strokeWidth="16" />
        <path d="M-20 178 C150 76 330 44 520 50" stroke="#ffffff" strokeWidth="6" />
        <path d="M-20 470 C120 520 300 560 470 560" stroke="#ffd344" strokeWidth="18" />
        <path d="M-20 440 C120 490 280 530 420 540" stroke="#ffffff" strokeWidth="6" />
      </g>
      <g fill="#0b3d8f" opacity=".85">
        {crowd.map((p) => (
          <g key={p.x}>
            <circle cx={p.x + 16} cy={548 - p.h - 14} r="13" />
            <rect x={p.x} y={548 - p.h} width="32" height={p.h + 30} rx="14" />
            {p.arm ? <rect x={p.x + 4} y={548 - p.h - 44} width="8" height="50" rx="4" transform={`rotate(-14 ${p.x + 8} ${548 - p.h})`} /> : null}
          </g>
        ))}
      </g>
      <rect width="1000" height="560" fill="url(#fadeBottom)" />
      <g>
        <ellipse cx="180" cy="540" rx="200" ry="14" fill="#02112f" opacity=".55" />
        <polygon points="10,420 330,420 372,385 50,385" fill="#eaf2ff" />
        <polygon points="105,404 250,404 270,394 125,394" fill="#12356e" />
        <rect x="10" y="420" width="320" height="120" fill="url(#boxFront)" />
        <polygon points="330,420 372,385 372,505 330,540" fill="#9fb8dc" />
        <rect x="10" y="420" width="320" height="7" fill="#d3e2f7" />
      </g>
      <g transform="rotate(-12 190 402)">
        <rect x="150" y="272" width="80" height="132" rx="4" fill="#ffffff" stroke="#c9d8ee" strokeWidth="2" />
        <path d="M172 330 l10 10 l20 -22" fill="none" stroke="#12356e" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g transform="translate(-22 -6)">
        <path d="M-10 175 L118 225 L92 305 L-10 262 Z" fill="#101a33" />
        <path d="M112 222 L140 234 L112 312 L86 300 Z" fill="#f4f7ff" />
        <path d="M128 240 C160 232 196 246 212 276 C220 292 214 304 204 302 C194 300 192 290 182 282 C186 300 184 318 170 322 C150 326 120 296 116 290 Z" fill="url(#skin)" />
        <path d="M204 296 C214 292 222 304 214 312 L200 322 C192 322 190 312 196 306 Z" fill="#6a3b20" />
      </g>
    </svg>
  );
}

function AwaitingVote() {
  return (
    <section className={styles.awaiting} aria-label="Voting is live, awaiting the first vote">
      <VotingScene />
      <div className={styles.awaitingContent}>
        <div className={styles.awaitingBox} aria-hidden="true">
          <Vote />
        </div>
        <div className={styles.awaitingLive}><Radio aria-hidden="true" /> VOTING IS NOW LIVE</div>
        <p className={styles.awaitingText}>Awaiting the first vote…</p>
      </div>
    </section>
  );
}

const CandidateList = memo(function CandidateList({ posts, awaiting = false }) {
  return posts.map((post) => {
    const total = post.candidates.reduce((sum, candidate) => sum + candidate.votes, 0);
    return (
      <section key={post.id} className={styles.resultGroup}>
        <h3>{post.name}</h3>
        <div className={styles.candidateGroup}>
          {post.candidates.map((candidate) => {
            const percentage = liveDisplayPercentage(candidate.votes, total);
            if (awaiting) {
              return (
                <div key={candidate.id} className={styles.candidateRow}>
                  <CandidatePhoto candidate={candidate} />
                  <div className={styles.candidateDetails}>
                    <span className={styles.candidateName}>{candidate.name}</span>
                    {candidate.branch ? <p className={styles.candidateBranch}>{candidate.branch}</p> : null}
                  </div>
                  <span className={styles.zeroVotes}>0 votes <strong>0.00%</strong></span>
                </div>
              );
            }
            return (
              <div key={candidate.id} className={styles.candidateRow}>
                <CandidatePhoto candidate={candidate} />
                <div className={styles.candidateDetails}>
                  <div className={styles.candidateLine}>
                    <span className={styles.candidateName}>{candidate.name}</span>
                    <span className={styles.candidateCount}>{candidate.votes.toLocaleString()} <span>{percentage}%</span></span>
                  </div>
                  {candidate.branch ? <p className={styles.candidateBranch}>{candidate.branch}</p> : null}
                  <div className={styles.progressTrack} role="progressbar" aria-label={`${candidate.name} vote share`} aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}>
                    <div className={styles.progressFill} style={{ width: `${percentage}%` }} />
                  </div>
                </div>
              </div>
            );
          })}
          {!post.candidates.length ? <p className={styles.emptyCandidates}>No candidates.</p> : null}
        </div>
      </section>
    );
  });
});

function AllCandidateResults({ posts, awaiting }) {
  const viewportRef = useRef(null);
  const contentRef = useRef(null);
  const pauseRef = useRef({ hover: false, focus: false });
  const [loop, setLoop] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return undefined;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let height = 0;
    let looping = false;
    let frame;
    let last = 0;
    let position = viewport.scrollTop;
    const measure = () => {
      height = content.getBoundingClientRect().height;
      looping = height > viewport.clientHeight + 1 && !motion.matches;
      setLoop(looping);
      if (!looping && viewport.scrollTop > 0 && height <= viewport.clientHeight + 1) {
        viewport.scrollTop = 0;
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(content);
    motion.addEventListener('change', measure);
    measure();
    const scroll = (time) => {
      if (!looping || pauseRef.current.hover || pauseRef.current.focus) {
        position = viewport.scrollTop;
        last = 0;
      } else {
        if (last) position = advanceLiveDisplayScroll(position, height, time - last);
        last = time;
        viewport.scrollTop = position;
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', measure);
    };
  }, []);

  return (
    <aside
      className={styles.resultsPanel}
      aria-label="All candidate results"
      onMouseEnter={() => { pauseRef.current.hover = true; }}
      onMouseLeave={() => { pauseRef.current.hover = false; }}
    >
      <h2 className={styles.panelTitle}><Users aria-hidden="true" /> All Candidate Results</h2>
      <div
        ref={viewportRef}
        className={styles.resultsViewport}
        tabIndex={0}
        aria-label="Candidate results, scroll for more"
        onFocusCapture={() => { pauseRef.current.focus = true; }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) pauseRef.current.focus = false;
        }}
      >
        <div ref={contentRef} className={styles.resultList}>        <CandidateList posts={posts} awaiting={awaiting} /></div>
                {loop ? <div className={styles.resultList} aria-hidden="true"><CandidateList posts={posts} awaiting={awaiting} /></div> : null}
      </div>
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
  const [soundStatus, setSoundStatus] = useState('off');
  const audioRef = useRef(null);
  const endAtRef = useRef(null);
  const serverOffsetRef = useRef(0);
  const requestRef = useRef(0);
  const acceptedRequestRef = useRef(0);
  const endTime = display?.electionEndAt ? new Date(display.electionEndAt).getTime() : NaN;
  const isLive = display?.status === 'live' && (!Number.isFinite(endTime) || !now || now + serverOffset < endTime);
  const isFinal = Boolean(display?.finalResultsAvailable && (display.status === 'ended' || display.status === 'stopped'));
  const awaitingFirstVote = isLive && display.votesCast === 0;
  const showResults = isLive || (isFinal && (display.status === 'stopped' || showFinal));
  const showLeaderboard = isLive && !awaitingFirstVote;
  const timeRemaining = now ? remaining(display?.electionEndAt, now + serverOffset) : '—';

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
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load the display.');
      if (typeof data.display?.electionName !== 'string' || !data.display.electionName.trim()) {
        throw new Error('The saved election name is missing.');
      }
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
    if (!window.Audio) {
      setSoundStatus('unavailable');
      return undefined;
    }
    let audio;
    try {
      audio = new Audio('/assets/audio.mp3');
      audio.preload = 'auto';
    } catch (soundError) {
      console.error('Unable to initialize live display sound:', soundError);
      setSoundStatus('unavailable');
      return undefined;
    }
    const sound = startLiveDisplaySound(audio, () => endAtRef.current, () => Date.now() + serverOffsetRef.current, setSoundStatus);
    audioRef.current = sound;
    return () => {
      audioRef.current = null;
      sound.stop();
    };
  }, [isLive]);

  useEffect(() => {
    if (display?.status !== 'ended') {
      setShowFinal(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setShowFinal(true), 5000);
    return () => window.clearTimeout(timer);
  }, [display?.status]);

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

  async function enterFullscreen() {
    try {
      await document.documentElement.requestFullscreen();
      setFullscreenError('');
    } catch {
      setFullscreenError('Fullscreen could not be opened. Use your browser’s fullscreen control.');
    }
  }

  return (
    <main className={styles.display}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <img src={SYSTEM_BRAND.logoUrl} alt="" className={styles.brandLogo} />
          <div>
            <p className={styles.brandName}>{SYSTEM_BRAND.name}</p>
            {SYSTEM_BRAND.tagline ? <p className={styles.brandTagline}>{SYSTEM_BRAND.tagline}</p> : null}
          </div>
        </div>
        <div className={styles.headerText}>
          {display ? <h1>{display.electionName}</h1> : null}
          {display?.cooperativeName ? <p>{display.cooperativeName}{display.branch ? ` · ${display.branch}` : ''}</p> : display?.branch ? <p>Branch: {display.branch}</p> : null}
        </div>
        <div className={styles.headerControls}>
          {isLive ? <span className={`${styles.statusBadge} ${styles.liveBadge}`}>{awaitingFirstVote ? <i className={styles.liveDot} aria-hidden="true" /> : <Radio aria-hidden="true" />} {awaitingFirstVote ? 'LIVE' : 'LIVE RESULTS'}</span> : isFinal ? <span className={`${styles.statusBadge} ${styles.finalBadge}`}>FINAL RESULTS</span> : null}
          <div className={styles.buttons}>
            {isLive && soundStatus === 'blocked' ? <button type="button" onClick={enableSound}>Enable sound</button> : null}
            <button type="button" onClick={enterFullscreen}>Enter fullscreen <Maximize aria-hidden="true" /></button>
          </div>
        </div>
      </header>
      {isLive && soundStatus === 'unavailable' ? <p role="alert" className={styles.notice}>Live display sound is unavailable on this device.</p> : null}
      {isFinal && display.status === 'stopped' ? <p className={styles.closedNotice}>Election stopped before its scheduled end.</p> : null}
      {fullscreenError ? <p role="alert" className={styles.notice}>{fullscreenError}</p> : null}
      {error ? <p role="alert" className={styles.notice}>{error} Live information is unavailable; retrying.</p> : null}
      {showResults ? (
        <div className={styles.resultsLayout}>
          {awaitingFirstVote ? <AwaitingVote /> : showLeaderboard ? <Leaderboard posts={display.posts} /> : (
          <section className={styles.winnersSection} aria-label="Winners">
            <h2 className={styles.winnersTitle}><Trophy aria-hidden="true" /> Winners <span /></h2>
            <div className={styles.winnerGrid} style={{ '--columns': Math.min(3, Math.max(1, display.posts.length)), '--rows': Math.min(2, Math.ceil(display.posts.length / 3) || 1) }}>
              {display.posts.map((post) => <WinnerCard key={post.id} post={post} />)}
              {!display.posts.length ? <p className={styles.emptyWinners}>No positions configured.</p> : null}
            </div>
          </section>
          )}
          <AllCandidateResults posts={display.posts} awaiting={awaitingFirstVote} />
        </div>
      ) : display ? (
        <div className={styles.stateMessage}>
          {display.status === 'upcoming' ? 'ELECTION NOT STARTED' : display.status === 'stopped' ? 'ELECTION STOPPED' : 'ELECTION ENDED'}
        </div>
      ) : !error ? <div className={styles.stateMessage}>Loading live election progress…</div> : null}
      {showLeaderboard ? (
        <StatisticsBar display={display} timeRemaining={timeRemaining} />
      ) : display && (isLive || display.status === 'upcoming') ? (
        <footer className={styles.footer}>
          <span className={styles.progressLabel}><Info aria-hidden="true" /> {isLive ? (awaitingFirstVote ? 'Election Ongoing…' : 'ELECTION IN PROGRESS…') : 'ELECTION NOT STARTED'}</span>
          <span className={styles.stat}><Users aria-hidden="true" /> Registered <strong>{display.registered.toLocaleString()}</strong></span>
          <span className={styles.stat}><Vote aria-hidden="true" /> Votes Cast <strong>{display.votesCast.toLocaleString()}</strong></span>
          <span className={styles.stat}><Percent aria-hidden="true" /> Turnout <strong>{display.turnout}%</strong></span>
          <span className={styles.countdown}><Clock aria-hidden="true" /> Time Remaining: <strong>{timeRemaining}</strong></span>
        </footer>
      ) : null}
    </main>
  );
}

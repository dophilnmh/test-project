'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Maximize, Radio, Trophy, Users, Vote } from 'lucide-react';
import { advanceLiveDisplayScroll, liveDisplayLeaders, liveDisplayPercentage } from '@/lib/electionLiveDisplay';
import { startLiveDisplaySound } from '@/lib/electionLiveDisplaySound';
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

function WinnerCard({ post, final }) {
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
              <div className={styles.winnerBadge}>{tied ? 'TIE' : final ? 'WINNER' : 'LEADING'}</div>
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

const CandidateList = memo(function CandidateList({ posts }) {
  return posts.map((post) => {
    const total = post.candidates.reduce((sum, candidate) => sum + candidate.votes, 0);
    return (
      <section key={post.id} className={styles.resultGroup}>
        <h3>{post.name}</h3>
        <div className={styles.candidateGroup}>
          {post.candidates.map((candidate) => {
            const percentage = liveDisplayPercentage(candidate.votes, total);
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

function AllCandidateResults({ posts }) {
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
        <div ref={contentRef} className={styles.resultList}><CandidateList posts={posts} /></div>
        {loop ? <div className={styles.resultList} aria-hidden="true"><CandidateList posts={posts} /></div> : null}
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
  const showResults = isLive || (isFinal && (display.status === 'stopped' || showFinal));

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
        <div className={styles.headerMark} aria-hidden="true"><Vote /></div>
        <div className={styles.headerText}>
          {display ? <h1>{display.electionName}</h1> : null}
          {display?.cooperativeName ? <p>{display.cooperativeName}{display.branch ? ` · ${display.branch}` : ''}</p> : display?.branch ? <p>Branch: {display.branch}</p> : null}
        </div>
        <div className={styles.headerControls}>
          {isLive ? <span className={`${styles.statusBadge} ${styles.liveBadge}`}><Radio aria-hidden="true" /> LIVE RESULTS</span> : isFinal ? <span className={`${styles.statusBadge} ${styles.finalBadge}`}>FINAL RESULTS</span> : null}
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
          <section className={styles.winnersSection} aria-label={isFinal ? 'Winners' : 'Leading candidates'}>
            <h2 className={styles.winnersTitle}><Trophy aria-hidden="true" /> {isFinal ? 'Winners' : 'Current Leaders'} <span /></h2>
            <div className={styles.winnerGrid} style={{ '--columns': Math.min(3, Math.max(1, display.posts.length)), '--rows': Math.min(2, Math.ceil(display.posts.length / 3) || 1) }}>
              {display.posts.map((post) => <WinnerCard key={post.id} post={post} final={isFinal} />)}
              {!display.posts.length ? <p className={styles.emptyWinners}>No positions configured.</p> : null}
            </div>
          </section>
          <AllCandidateResults posts={display.posts} />
        </div>
      ) : display ? (
        <div className={styles.stateMessage}>
          {display.status === 'upcoming' ? 'ELECTION NOT STARTED' : display.status === 'stopped' ? 'ELECTION STOPPED' : 'ELECTION ENDED'}
        </div>
      ) : !error ? <div className={styles.stateMessage}>Loading live election progress…</div> : null}
      {display && (isLive || display.status === 'upcoming') ? (
        <footer className={styles.footer}>
          <span className={styles.progressLabel}><Clock aria-hidden="true" /> {isLive ? 'ELECTION IN PROGRESS…' : 'ELECTION NOT STARTED'}</span>
          <span>Registered <strong>{display.registered.toLocaleString()}</strong></span>
          <span>Votes cast <strong>{display.votesCast.toLocaleString()}</strong></span>
          <span>Turnout <strong>{display.turnout}%</strong></span>
          <span className={styles.countdown}>Time Remaining: <strong>{now ? remaining(display.electionEndAt, now + serverOffset) : '—'}</strong></span>
        </footer>
      ) : null}
    </main>
  );
}

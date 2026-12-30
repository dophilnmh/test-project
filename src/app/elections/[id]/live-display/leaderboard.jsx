'use client';

import { useEffect, useRef, useState } from 'react';
import {
  BarChart3, ClipboardCheck, Coins, Crown, FileText, Gauge, GraduationCap, HeartPulse,
  Landmark, Medal, Music, Shield, Star, Timer, Trophy, Users, Vote,
} from 'lucide-react';
import { liveDisplayRanks } from '@/lib/electionLiveDisplay';
import styles from './leaderboard.module.css';

// Assigned by position order, so any set of configured positions gets distinct icons.
const POSITION_ICONS = [Crown, Users, FileText, Coins, BarChart3, Trophy, HeartPulse, GraduationCap, Music, Landmark, Shield, Star, Medal];
const ACCENTS = [styles.blue, styles.purple, styles.green];
const MIN_COLUMN_WIDTH = 250;
const COLUMN_GAP = 8;
const PAGE_INTERVAL_MS = 10_000;

function Picture({ url, className, fallback = null }) {
  const [failedUrl, setFailedUrl] = useState('');
  if (url && url !== failedUrl) {
    return <img className={className} src={url} alt="" onError={() => setFailedUrl(url)} />;
  }
  return fallback;
}

function initials(name) {
  const words = name.trim().split(/\s+/);
  return `${words[0]?.[0] || ''}${words.length > 1 ? words[words.length - 1][0] : ''}`.toUpperCase();
}

function PositionColumn({ post, Icon }) {
  const ranks = liveDisplayRanks(post.candidates);
  return (
    <section className={styles.column} aria-label={post.name}>
      <h3 className={styles.heading}><Icon aria-hidden="true" /> <span>{post.name}</span></h3>
      <ol className={styles.list} tabIndex={0} aria-label={`${post.name} ranking`}>
        {post.candidates.map((candidate, index) => {
          const leading = ranks[index] === 1 && candidate.votes > 0;
          return (
            <li key={candidate.id} className={`${styles.row} ${leading ? styles.leading : ACCENTS[index % ACCENTS.length]}`}>
              <span className={styles.rank}>{ranks[index]}</span>
              <Picture
                url={candidate.photoUrl}
                className={styles.photo}
                fallback={<span className={styles.photo} aria-hidden="true">{initials(candidate.name)}</span>}
              />
              <Picture url={candidate.logoUrl} className={styles.logo} />
              <span className={styles.name}>{candidate.name}</span>
              <strong className={styles.votes}>{candidate.votes.toLocaleString()}</strong>
              {leading ? <Crown className={styles.crown} aria-label="Leading" /> : null}
            </li>
          );
        })}
        {!post.candidates.length ? <li className={styles.empty}>No candidates.</li> : null}
      </ol>
    </section>
  );
}

export function Leaderboard({ posts }) {
  const boardRef = useRef(null);
  const pausedRef = useRef(false);
  const [perPage, setPerPage] = useState(1);
  const visible = Math.max(1, Math.min(perPage, posts.length));

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return undefined;
    const observer = new ResizeObserver(() => {
      setPerPage(Math.max(1, Math.floor((board.clientWidth + COLUMN_GAP) / (MIN_COLUMN_WIDTH + COLUMN_GAP))));
    });
    observer.observe(board);
    return () => observer.disconnect();
  }, []);

  // A projector has nobody to scroll it, so cycle through positions that do not fit.
  useEffect(() => {
    if (posts.length <= visible) return undefined;
    const timer = window.setInterval(() => {
      const board = boardRef.current;
      if (!board || pausedRef.current) return;
      const atEnd = board.scrollLeft + board.clientWidth >= board.scrollWidth - 2;
      board.scrollTo({
        left: atEnd ? 0 : board.scrollLeft + board.clientWidth + COLUMN_GAP,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }, PAGE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [posts.length, visible]);

  return (
    <section
      className={styles.leaderboard}
      aria-label="Live results by position"
      onMouseEnter={() => { pausedRef.current = true; }}
      onMouseLeave={() => { pausedRef.current = false; }}
    >
      <div ref={boardRef} className={styles.board} style={{ '--visible': visible, '--gap': `${COLUMN_GAP}px` }}>
        {posts.map((post, index) => (
          <PositionColumn key={post.id} post={post} Icon={POSITION_ICONS[index % POSITION_ICONS.length]} />
        ))}
        {!posts.length ? <p className={styles.empty}>No positions configured.</p> : null}
      </div>
      {posts.length > visible ? (
        <p className={styles.pageHint}>{posts.length} positions · showing {visible} at a time</p>
      ) : null}
    </section>
  );
}

function Stat({ icon: Icon, label, children }) {
  return (
    <div className={styles.stat}>
      <Icon aria-hidden="true" />
      <div>
        <p className={styles.statLabel}>{label}</p>
        {children}
      </div>
    </div>
  );
}

export function StatisticsBar({ display, timeRemaining }) {
  return (
    <footer className={styles.statsBar}>
      <Stat icon={Users} label="Registered Voters"><p className={styles.statValue}>{display.registered.toLocaleString()}</p></Stat>
      <Stat icon={Vote} label="Votes Cast"><p className={styles.statValue}>{display.votesCast.toLocaleString()}</p></Stat>
      <Stat icon={Gauge} label="Turnout"><p className={styles.statValue}>{display.turnout}%</p></Stat>
      <Stat icon={Timer} label="Time Remaining">
        <p className={`${styles.statValue} ${styles.time}`}>{timeRemaining}</p>
        {/^(\d+d )?\d\d:/.test(timeRemaining) ? <p className={styles.units}><span>HRS</span><span>MIN</span><span>SEC</span></p> : null}
      </Stat>
      <div className={styles.election}>
        <ClipboardCheck aria-hidden="true" />
        <div>
          <p className={styles.electionName}>{display.electionName}</p>
          <p className={styles.location}>
            {[display.venue, display.cooperativeName, display.branch].filter(Boolean).join(' • ')}
          </p>
          <p className={styles.liveUpdate}>● LIVE UPDATE</p>
        </div>
      </div>
    </footer>
  );
}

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

function PositionColumn({ post, Icon, final }) {
  const listRef = useRef(null);
  const pausedRef = useRef({ hover: false, focus: false });
  const ranks = liveDisplayRanks(post.candidates);

  useEffect(() => {
    const list = listRef.current;
    if (!final || !list) return undefined;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame;
    let last = 0;
    let position = list.scrollTop;
    let pauseUntil = 0;
    const scroll = (time) => {
      const max = list.scrollHeight - list.clientHeight;
      if (motion.matches || document.hidden || pausedRef.current.hover || pausedRef.current.focus || max <= 1) {
        position = list.scrollTop;
        last = 0;
        pauseUntil = 0;
      } else if (time >= pauseUntil) {
        if (last) position += Math.min(time - last, 50) * 0.025;
        if (position >= max) {
          position = 0;
          list.scrollTop = max;
          pauseUntil = time + 3000;
        } else {
          list.scrollTop = position;
        }
        last = time;
      } else {
        last = 0;
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [final]);

  return (
    <section className={styles.column} aria-label={post.name}>
      <h3 className={styles.heading}><Icon aria-hidden="true" /> <span>{post.name}</span></h3>
      <ol
        ref={listRef}
        className={`${styles.list} ${final ? styles.finalList : ''}`}
        tabIndex={0}
        aria-label={`${post.name} ranking, scroll for more`}
        onMouseEnter={() => { pausedRef.current.hover = true; }}
        onMouseLeave={() => { pausedRef.current.hover = false; }}
        onFocus={() => { pausedRef.current.focus = true; }}
        onBlur={() => { pausedRef.current.focus = false; }}
      >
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
              {leading ? <Crown className={styles.crown} aria-label={final ? 'Highest votes' : 'Leading'} /> : null}
            </li>
          );
        })}
        {!post.candidates.length ? <li className={styles.empty}>No candidates.</li> : null}
      </ol>
    </section>
  );
}

export function Leaderboard({ posts, final = false }) {
  return (
    <section
      className={styles.leaderboard}
      aria-label={final ? 'Final results by position' : 'Live results by position'}
    >
      <div className={styles.board} style={{ '--columns': Math.max(1, posts.length) }}>
        {posts.map((post, index) => (
          <PositionColumn key={post.id} post={post} Icon={POSITION_ICONS[index % POSITION_ICONS.length]} final={final} />
        ))}
        {!posts.length ? <p className={styles.empty}>No positions configured.</p> : null}
      </div>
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

export function StatisticsBar({ display, timeRemaining, final = false }) {
  return (
    <footer className={styles.statsBar}>
      <Stat icon={Users} label="Registered Voters"><p className={styles.statValue}>{display.registered.toLocaleString()}</p></Stat>
      <Stat icon={Vote} label="Votes Cast"><p className={styles.statValue}>{display.votesCast.toLocaleString()}</p>{final ? <p className={styles.statDetail}>Candidate votes</p> : null}</Stat>
      <Stat icon={Gauge} label="Turnout"><p className={styles.statValue}>{display.turnout}%</p>{final ? <p className={styles.statDetail}>Voters who submitted a ballot</p> : null}</Stat>
      <Stat icon={final ? ClipboardCheck : Timer} label={final ? 'Election Status' : 'Time Remaining'}>
        {final ? <p className={`${styles.statValue} ${styles.finalStatus}`}>ENDED – FINAL RESULTS</p> : (
          <>
            <p className={`${styles.statValue} ${styles.time}`}>{timeRemaining}</p>
            {/^(\d+d )?\d\d:/.test(timeRemaining) ? <p className={styles.units}><span>HRS</span><span>MIN</span><span>SEC</span></p> : null}
          </>
        )}
      </Stat>
      <div className={styles.election}>
        <ClipboardCheck aria-hidden="true" />
        <div>
          <p className={styles.electionName}>{display.electionName}</p>
          <p className={styles.location}>
            {[display.venue, display.cooperativeName, display.branch].filter(Boolean).join(' • ')}
          </p>
          {!final ? <p className={styles.liveUpdate}>● LIVE UPDATE</p> : null}
        </div>
      </div>
    </footer>
  );
}

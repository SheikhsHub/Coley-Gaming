import { useEffect, useRef } from 'react';
import type { PlayerProfile } from '../../ui/players';
import { PLAYER_COLOURS } from '../../ui/players';
import { play, playChime, playDashTick } from '../../ui/sound';
import { COUNTDOWN_STEP_MS } from './rules';

/** Buzz the phone where the browser allows it (Android; iPhone browsers ignore it). */
export function buzz(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Not supported.
  }
}

/** A see-through 3, 2, 1 over the canvas, like the start of a race. */
/** Speed streaks for the countdown: [top %, length %, colour, delay ms, thickness px]. Fixed, so every phone shows the same. */
const STREAKS: [number, number, string, number, number][] = [
  [8, 30, 'y', 0, 6], [14, 18, 'w', 120, 3], [21, 42, 'p', 60, 5], [27, 12, 'g', 200, 3], [33, 26, 'y', 160, 4],
  [40, 38, 'w', 20, 3], [46, 16, 'p', 260, 6], [55, 34, 'g', 90, 4], [61, 22, 'y', 220, 3], [67, 44, 'w', 140, 5],
  [73, 14, 'p', 40, 3], [80, 30, 'y', 180, 6], [86, 20, 'g', 100, 3], [92, 36, 'p', 240, 4],
];

/**
 * A see-through race-start 3, 2, 1 over the canvas, in the house colours: each number streaks in
 * with layered pink, yellow and grey outlines while speed lines fly past. Always counts from 3,
 * even if a slow connection reports a little more time.
 */
export function Countdown({ msToGo }: { msToGo: number }) {
  const n = Math.min(3, Math.max(1, Math.ceil(msToGo / COUNTDOWN_STEP_MS)));
  const last = useRef(0);
  useEffect(() => {
    if (last.current === n) return;
    last.current = n;
    playDashTick(n === 1 ? 2 : 6);
    buzz(60);
  }, [n]);
  return (
    <div className="sk-countdown race" role="timer" aria-live="assertive" aria-label={`Starting in ${n}`}>
      <div key={`s${n}`} className="sk-streaks" aria-hidden>
        {STREAKS.map(([top, len, c, delay, h], i) => (
          <i key={i} className={`c-${c}`} style={{ top: `${top}%`, width: `${len}%`, height: h, animationDelay: `${delay}ms` }} />
        ))}
      </div>
      <span key={n} className="sk-count" aria-hidden>
        <b className="l-pink">{n}</b>
        <b className="l-yellow">{n}</b>
        <b className="l-grey">{n}</b>
        <b className="l-face">{n}</b>
      </span>
    </div>
  );
}

/** Ticks once a second in the last ten, and buzzes on phones that can. */
export function LastTen({ msLeft }: { msLeft: number }) {
  const sec = Math.ceil(msLeft / 1000);
  const last = useRef(0);
  useEffect(() => {
    if (sec > 10 || sec < 1 || last.current === sec) return;
    last.current = sec;
    playDashTick(sec);
    buzz(sec <= 3 ? 120 : 40);
  }, [sec]);
  return null;
}

/** The whole screen says who has the phone next, so nobody forgets to pass it. */
export function PassScreen({ profile, onReady, title = 'Pass the phone to', note = 'Everyone else, look away.', button }: {
  profile: PlayerProfile;
  onReady: () => void;
  title?: string;
  note?: string;
  button?: string;
}) {
  const colour = PLAYER_COLOURS.find((c) => c.id === profile.colour)?.hex ?? '#25242a';
  useEffect(() => buzz([80, 60, 80]), []);
  return (
    <div className="sk-pass" style={{ ['--pass' as string]: colour }} role="dialog" aria-modal="true" aria-label={`${title} ${profile.name}`}>
      <span className="sk-pass-label">{title}</span>
      <strong className="sk-pass-name">{profile.name}</strong>
      {!button && <span className="sk-pass-arrow" aria-hidden="true">→</span>}
      <p>{note}</p>
      <button className="primary" onClick={onReady}>{button ?? `I’m ${profile.name} — show my word`}</button>
    </div>
  );
}

/** Sparks thrown out from the points: [angle deg, distance %, colour]. */
const SPARKS: [number, number, string][] = Array.from({ length: 18 }, (_, i) => [i * 20 + (i % 2 ? 8 : 0), i % 3 === 0 ? 130 : i % 3 === 1 ? 100 : 75, ['y', 'p', 'w'][i % 3]!]);

/**
 * The end of a Sketch It round, on every phone. A correct guess gets a Candy Crush-style pop: the
 * guesser's points burst onto the screen with sparks and a chime, then the drawer's points follow.
 * Nobody got it: a short low tone and nothing else.
 */
export function RoundBurst({ roundKey, guesser, colour, points, quick, drawer, drawerPoints }: {
  roundKey: string;
  guesser: string | null;
  colour: string;
  points: number;
  quick: boolean;
  drawer: string;
  drawerPoints: number;
}) {
  const played = useRef('');
  useEffect(() => {
    if (played.current === roundKey) return;
    played.current = roundKey;
    if (guesser) {
      playChime('sketch');
      buzz(40);
    } else play('timeout', 'sketch');
  }, [roundKey, guesser]);
  if (!guesser) return null;
  return (
    <div key={roundKey} className="sk-burst" style={{ ['--who' as string]: colour }} role="status" aria-live="polite">
      <div className="sk-burst-sparks" aria-hidden>
        {SPARKS.map(([deg, dist, c], i) => (
          <i key={i} className={`c-${c}`} style={{ ['--a' as string]: `${deg}deg`, ['--d' as string]: `${dist}px` }} />
        ))}
      </div>
      <strong className="sk-burst-points">+{points}</strong>
      <span className="sk-burst-who">{guesser} got it!</span>
      {quick && <span className="sk-burst-quick">⚡ Quick bonus</span>}
      <span className="sk-burst-drawer">+{drawerPoints} {drawer}</span>
    </div>
  );
}

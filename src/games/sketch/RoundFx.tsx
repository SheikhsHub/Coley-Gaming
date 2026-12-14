import { useEffect, useRef } from 'react';
import type { PlayerProfile } from '../../ui/players';
import { PLAYER_COLOURS } from '../../ui/players';
import { playDashTick } from '../../ui/sound';

/** Buzz the phone where the browser allows it (Android; iPhone browsers ignore it). */
export function buzz(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Not supported.
  }
}

/** A see-through 3, 2, 1 over the canvas, like the start of a race. */
export function Countdown({ msToGo }: { msToGo: number }) {
  const n = Math.max(1, Math.ceil(msToGo / 1000));
  const last = useRef(0);
  useEffect(() => {
    if (last.current === n) return;
    last.current = n;
    playDashTick(n === 1 ? 2 : 6);
    buzz(60);
  }, [n]);
  return (
    <div className="sk-countdown" role="timer" aria-live="assertive" aria-label={`Starting in ${n}`}>
      <span key={n} className={`sk-count n${n}`}>{n}</span>
      <small>Get ready</small>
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

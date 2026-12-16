import { playBoardCountdown } from './sound';
import { computerLabel } from './ComputerOptions';
import { Confetti } from './Confetti';
import { haptic } from './feedback';
/** Pieces every game screen shares: player bar, turn timer, lock code, result panel. */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameStatus, Seat } from '../engine/types';
import type { SeatController } from '../engine/session';
import { commit, generateSecret, verify, type Commitment } from '../engine/fairplay';
import { Icon } from './Icon';
import { colourHex, type PlayerProfile } from './players';
import { defaultShareText, shareResult } from './share';

export function seatStyle(p: PlayerProfile, colour = colourHex(p.colour)): CSSProperties {
  return { '--seat': colour } as CSSProperties;
}

/**
 * The label on the active player's card. "Your turn" appears only on that
 * player's own device in a room, or for a person on a shared screen; everyone
 * else sees "Active".
 */
export function turnLabel(seat: Seat, seats: SeatController[], mySeat?: Seat): string {
  const mine = mySeat !== undefined ? seat === mySeat : seats[seat]?.kind === 'human';
  return mine ? 'Your turn' : 'Active';
}

/** The gold turn pill, for screens with their own seat cards. */
export function TurnTag({ text }: { text: string }) {
  return <span className="chip-turn">{text}</span>;
}

export function PlayerBar({
  profiles,
  seats,
  active,
  badges = {},
  seatColours,
  mySeat,
  activeLabel,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  active: Seat | null;
  badges?: Record<number, string>;
  seatColours?: readonly string[];
  /** This device's seat in a room; leave out on one shared screen. */
  mySeat?: Seat;
  /** Overrides the label on the active card (default: "Your turn" or "Active"). */
  activeLabel?: (seat: Seat) => string;
}) {
  const label = activeLabel ?? ((i: Seat) => turnLabel(i, seats, mySeat));
  return (
    <ul className="player-bar strong-turn">
      {profiles.map((p, i) => (
        <li key={i} className={`player-chip ${active === i ? 'active' : ''}`} style={seatStyle(p, seatColours?.[i])} aria-current={active === i ? 'step' : undefined}>
          <span className="seat-badge small">
            <Icon id={p.icon} size={24} />
          </span>
          <span className="chip-text">
            <span className="chip-name">{p.name}</span>
            {seats[i]?.kind === 'computer' && <span className="chip-sub">{computerLabel(seats[i].level)}</span>}
            {badges[i] && <span className="chip-badge">{badges[i]}</span>}
            {active === i && <span className="chip-turn">{label(i)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function TurnTimer({ remaining, total, boardPulse = false }: { remaining: number | null; total: number; boardPulse?: boolean }) {
  const secs = remaining === null ? null : Math.ceil(remaining / 1000);
  useEffect(() => {
    if (boardPulse && secs !== null) playBoardCountdown(secs);
  }, [boardPulse, secs]);
  if (remaining === null) return <div className="turn-timer off" aria-hidden />;
  const frac = Math.max(0, Math.min(1, remaining / total));
  return (
    <div className={`turn-timer ${secs !== null && secs <= 5 ? 'low' : ''}`} role="timer" aria-label={`${secs} seconds left`}>
      <div className="turn-fill" style={{ transform: `scaleX(${frac})` }} />
      <span className="turn-secs">{secs}s</span>
    </div>
  );
}

/**
 * Commits to a mine map when the game starts and verifies it when it ends.
 * In remote play the server does this; on one screen it runs on this device.
 */
export function useMineLock(mineMap: number[]) {
  const key = mineMap.join(',');
  const [lock, setLock] = useState<{ secret: string; commitment: Commitment } | null>(null);
  useEffect(() => {
    let live = true;
    const secret = generateSecret();
    void commit({ cells: mineMap }, secret).then((commitment) => live && setLock({ secret, commitment }));
    return () => {
      live = false;
    };
    // The map is fixed for a game; `key` changes only on a new game.
  }, [key]);
  return lock;
}

export function LockBadge({
  lock,
  mineMap,
  revealed,
  noun = 'mine',
}: {
  lock: { secret: string; commitment: Commitment } | null;
  mineMap: number[];
  revealed: boolean;
  /** What is hidden: 'mine' or 'trap'. */
  noun?: 'mine' | 'trap';
}) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    if (!revealed || !lock) return;
    void verify({ map: { cells: mineMap }, secret: lock.secret }, lock.commitment.hash).then(setOk);
  }, [revealed, lock, mineMap]);
  if (!lock) return null;
  return (
    <details className="lock">
      <summary>
        <span aria-hidden>🔒</span> {noun === 'trap' ? 'Trap' : 'Mine'} lock <code>{lock.commitment.short}</code>
        {revealed && ok !== null && <span className={ok ? 'lock-ok' : 'lock-bad'}>{ok ? ' ✓ verified' : ' ✗ mismatch'}</span>}
      </summary>
      {revealed ? (
        <div className="lock-body">
          <p>The {noun} map and secret, revealed:</p>
          <p>
            {noun === 'trap' ? 'Traps' : 'Mines'} (square numbers): <code>{[...mineMap].sort((a, b) => a - b).join(', ')}</code>
          </p>
          <p>
            Secret: <code>{lock.secret}</code>
          </p>
          <p>
            Recomputed lock: <code>{lock.commitment.hash}</code>
          </p>
          <p>{ok ? `They reproduce the lock code shown at the start, so the ${noun}s never moved.` : 'Checking…'}</p>
        </div>
      ) : (
        <div className="lock-body">
          <p>
            The {noun}s were placed before the first move, spread equally across the board. This code locks the map: at the end the map
            and a secret are revealed, and anyone can check they produce this exact code.
          </p>
        </div>
      )}
    </details>
  );
}

export function ResultPanel({
  status,
  profiles,
  seatColours,
  onAgain,
  onExit,
  children,
  shareText,
}: {
  /** What Share sends (the score; the site link is added). Defaults to the result headline. */
  shareText?: string;
  status: GameStatus;
  profiles: PlayerProfile[];
  seatColours?: readonly string[];
  /** Absent in an online room for everyone but the host. */
  onAgain?: () => void;
  onExit: () => void;
  children?: ReactNode;
}) {
  const [shared, setShared] = useState<'shared' | 'copied' | 'failed' | null>(null);
  useEffect(() => {
    if (status.kind === 'won') haptic('win');
  }, [status.kind]);
  if (status.kind === 'playing') return null;
  const title =
    status.kind === 'draw'
      ? "It's a draw"
      : status.winners.length === 1
        ? `${profiles[status.winners[0]!]?.name ?? 'Someone'} wins!`
        : `${status.winners.map((w) => profiles[w]?.name).join(' & ')} win!`;
  const winnerSeat = status.kind === 'won' && status.winners.length === 1 ? status.winners[0] : undefined;
  const winner = winnerSeat === undefined ? undefined : profiles[winnerSeat];
  return (
    <div className="result" role="status">
      <Confetti active={status.kind === 'won'} />
      <div className="result-card" style={winner && winnerSeat !== undefined ? seatStyle(winner, seatColours?.[winnerSeat]) : undefined}>
        {winner && (
          <span className="seat-badge result-token">
            <Icon id={winner.icon} size={30} />
          </span>
        )}
        <h2>{title}</h2>
        {children}
        <button
          className="share-btn"
          onClick={async () => setShared(await shareResult(shareText ?? defaultShareText(title)))}
        >
          Share
        </button>
        <p className="share-note" aria-live="polite">
          {shared === 'copied' ? 'Copied. Paste it anywhere.' : shared === 'failed' ? 'Could not share from here.' : ''}
        </p>
        <div className="actions">
          {onAgain ? (
            <button className="primary" onClick={onAgain}>
              Play again
            </button>
          ) : (
            <p className="note result-wait">Waiting for the host to play again.</p>
          )}
          <button className="secondary" onClick={onExit}>
            Game selection
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Calls `reset` when a finished match gives way to a new one (Play again, here
 * or from the room host), so answer cards, picks and typed text from the old
 * match never cover the new one.
 */
export function useNewMatch(over: boolean, reset: () => void) {
  const wasOver = useRef(over);
  const latest = useRef(reset);
  latest.current = reset;
  useEffect(() => {
    if (wasOver.current && !over) latest.current();
    wasOver.current = over;
  }, [over]);
}

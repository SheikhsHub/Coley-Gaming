import { useEffect, useMemo, useState } from 'react';
import type { PlayerProfile as Profile } from '../../ui/players';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { LockBadge, PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useFairLock, useGame, type OnlineHandle } from '../../online/useGame';
import { Board } from './Board';
import { utttRules, winningLine, type Trap, type UtttState } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'place':
      return 'move';
    case 'board-won':
      return 'capture';
    case 'mine':
      return 'explosion';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

export function trapMessage(trap: Trap, who: string, next: string): string {
  if (trap === 'flip') return `Mine! ${who}'s mark flipped to ${next}.`;
  if (trap === 'skip') return `Mine! ${who} loses their next turn.`;
  return `Mine! ${who}'s mark was wiped out.`;
}

/**
 * The notice for a move's mine, timeout or lost turn, or null. Shown in a
 * status line under the board; it never covers the board or holds up play.
 */
export function noticeFor(events: readonly GameEvent[], profiles: Profile[]): { text: string; boom: number | null } | null {
  const mine = events.find((e) => e.kind === 'mine');
  const timeout = events.find((e) => e.kind === 'timeout');
  const skipped = events.filter((e) => e.kind === 'skipped');
  const parts: string[] = [];
  let boom: number | null = null;
  if (mine) {
    const seat = mine.seat as number;
    parts.push(trapMessage(mine.trap as Trap, profiles[seat]!.name, profiles[(seat + 1) % profiles.length]!.name));
    boom = mine.cell as number;
  } else if (timeout) parts.push(`Time's up — ${profiles[timeout.seat as number]!.name} loses the turn.`);
  for (const sk of skipped) parts.push(`${profiles[sk.seat as number]!.name} sits this turn out.`);
  return parts.length ? { text: parts.join(' '), boom } : null;
}

export function UtttScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  /** Remote room: the server referees and this device is one seat. */
  online?: OnlineHandle;
}) {
  const config = useMemo(() => ({ seats, options: {}, timerOn, turnSeconds, soundFor }), [seats, timerOn, turnSeconds]);
  const game = useGame(utttRules, config, false, online);
  const s: UtttState = game.session.game;
  const fair = useFairLock(s.mineMap, game);
  const lock = fair.lock;
  const over = game.session.status.kind !== 'playing';

  // Mine, timeout and lost-turn notices sit in a status line under the board until the next move.
  // Turn and board eligibility come straight from the game state, so the next move is never held up.
  const [banner, setBanner] = useState<{ text: string; key: number; boom: number | null } | null>(null);
  useEffect(() => {
    const n = noticeFor(game.session.lastEvents, profiles);
    setBanner(n ? { ...n, key: Date.now() } : null);
  }, [game.session.lastEvents, profiles]);

  const boardsWon = profiles.map((_, i) => s.boards.filter((b) => b === i).length);
  const badges: Record<number, string> = {};
  profiles.forEach((_, i) => {
    const parts: string[] = [];
    if (s.mode === 'nine') parts.push(`${boardsWon[i]} board${boardsWon[i] === 1 ? '' : 's'}`);
    if (s.skipNext[i]) parts.push('Skips next');
    if (parts.length) badges[i] = parts.join(' · ');
  });

  return (
    <main className="play theme-uttt">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>{s.mode === 'nine' ? 'Ultimate Tic Tac Toe' : 'Ultimate Tic Tac Toe · Big Board'}</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} active={over ? null : game.seat} badges={badges} mySeat={online?.mySeat} />
      <TurnTimer boardPulse remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over
          ? 'Game over'
          : game.isHumanTurn
            ? `${profiles[game.seat!]!.name}, your move${s.mode === 'nine' ? (s.forced === null ? ' — play in any open board' : ' — play in the glowing board') : ''}`
            : `${profiles[game.seat!]!.name} is thinking…`}
      </p>
      {s.mode === 'nine' && !over && <MineTip />}
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        {s.mode === 'nine' && (
          <p className="result-sub">{winningLine(s) ? 'Three boards in a row.' : 'Big board full — most boards won decides it.'}</p>
        )}
        {s.mode === 'nine' && (
          <p className="result-sub">{profiles.map((p, i) => `${p.name}: ${boardsWon[i]} boards`).join(' · ')}</p>
        )}
        <p className="result-sub">Mines are now shown on the board (✹). Open the mine lock below the board to check them.</p>
      </ResultPanel>
      <div className="board-wrap">
        <Board
          state={s}
          profiles={profiles}
          interactive={game.isHumanTurn}
          onCell={(c) => game.humanMove(game.seat!, c)}
          showMines={over}
          boom={banner?.boom ?? null}
          boomKey={banner?.key}
        />
      </div>
      <p className="board-notice" role="status" aria-live="polite">
        {banner && <span key={banner.key}>✹ {banner.text}</span>}
      </p>
      <LockBadge lock={lock} mineMap={fair.map} revealed={over} />
    </main>
  );
}

const TIP_KEY = 'allhere.uttt.minetip.v1';

/** Shown until someone taps Got it: what the hidden mines do. */
function MineTip() {
  const [show, setShow] = useState(() => {
    try { return localStorage.getItem(TIP_KEY) !== 'seen'; } catch { return false; }
  });
  if (!show) return null;
  const close = () => {
    try { localStorage.setItem(TIP_KEY, 'seen'); } catch { /* storage blocked */ }
    setShow(false);
  };
  return (
    <aside className="uttt-tip" role="note">
      <strong>Hidden mines</strong>
      <span>Some squares hide a mine. Land on one and your mark flips to the other player, you lose your next turn, or your mark is wiped out. Where you play sends the next player to that board.</span>
      <button className="secondary" onClick={close}>Got it</button>
    </aside>
  );
}

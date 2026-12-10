import { useEffect, useMemo, useState } from 'react';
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

  // Banner for traps and lost turns, shown for a few seconds.
  const [banner, setBanner] = useState<{ text: string; key: number; boom: number | null } | null>(null);
  useEffect(() => {
    const ev = game.session.lastEvents;
    const mine = ev.find((e) => e.kind === 'mine');
    const timeout = ev.find((e) => e.kind === 'timeout');
    const skipped = ev.find((e) => e.kind === 'skipped');
    let text: string | null = null;
    let boom: number | null = null;
    if (mine) {
      const seat = mine.seat as number;
      text = trapMessage(mine.trap as Trap, profiles[seat]!.name, profiles[(seat + 1) % profiles.length]!.name);
      boom = mine.cell as number;
    } else if (timeout) text = `Time's up — ${profiles[timeout.seat as number]!.name} loses the turn.`;
    else if (skipped) text = `${profiles[skipped.seat as number]!.name} sits this turn out.`;
    if (!text) return;
    setBanner({ text, key: Date.now(), boom });
    const id = setTimeout(() => setBanner(null), 2800);
    return () => clearTimeout(id);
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
        <h1>{s.mode === 'nine' ? 'Ultimate Tic Tac Toe' : 'Four in a Row'}</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} active={game.seat} badges={badges} />
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over
          ? 'Game over'
          : game.isHumanTurn
            ? `${profiles[game.seat!]!.name}, your move${s.mode === 'nine' ? (s.forced === null ? ' — play in any open board' : ' — play in the glowing board') : ''}`
            : `${profiles[game.seat!]!.name} is thinking…`}
      </p>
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
        {banner && (
          <div key={banner.key} className="banner" role="alert">
            {banner.text}
          </div>
        )}
      </div>
      <LockBadge lock={lock} mineMap={fair.map} revealed={over} />
    </main>
  );
}

import { useEffect, useMemo, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { LockBadge, PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useFairLock, useGame, type OnlineHandle } from '../../online/useGame';
import { CheckersBoard } from './Board';
import { checkersRules, legalMoves, type Trap, type Variant } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'move':
      return 'move';
    case 'capture':
    case 'crown':
      return 'capture';
    case 'trap':
      return 'explosion';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

export function trapMessage(trap: Trap, who: string): string {
  if (trap === 'remove') return `Trap! ${who}'s piece was taken off the board.`;
  if (trap === 'freeze') return `Trap! ${who}'s piece is frozen for one turn.`;
  return `Trap! ${who}'s piece was sent back home.`;
}

export function CheckersScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  variant,
  onExit,
  online,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  variant: Variant;
  onExit: () => void;
  /** Remote room: the server referees and this device is one seat. */
  online?: OnlineHandle;
}) {
  const config = useMemo(() => ({ seats, options: { variant }, timerOn, turnSeconds, soundFor }), [seats, variant, timerOn, turnSeconds]);
  const game = useGame(checkersRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const fair = useFairLock(s.trapMap, game);
  const lock = fair.lock;
  const bottomSeat = seats[0]?.kind === 'computer' && seats[1]?.kind === 'human' ? 1 : 0;

  const [banner, setBanner] = useState<{ text: string; key: number } | null>(null);
  useEffect(() => {
    const ev = game.session.lastEvents;
    const trap = ev.find((e) => e.kind === 'trap');
    const timeout = ev.find((e) => e.kind === 'timeout');
    const pass = ev.find((e) => e.kind === 'frozen-pass');
    let text: string | null = null;
    if (trap) text = trapMessage(trap.trap as Trap, profiles[trap.seat as number]!.name);
    else if (pass) text = `${profiles[pass.seat as number]!.name}'s only movable piece is frozen — turn passes.`;
    else if (timeout) text = `Time's up — ${profiles[timeout.seat as number]!.name} loses the turn.`;
    if (!text) return;
    setBanner({ text, key: Date.now() });
    const id = setTimeout(() => setBanner(null), 2800);
    return () => clearTimeout(id);
  }, [game.session.lastEvents, profiles]);

  const counts = [0, 1].map((seat) => s.board.filter((p) => p?.seat === seat).length);
  const badges: Record<number, string> = { 0: `${counts[0]} pieces`, 1: `${counts[1]} pieces` };
  const moves = game.isHumanTurn ? legalMoves(s) : [];
  const mustCapture = moves.length > 0 && moves[0]!.captures.length > 0;

  return (
    <main className="play theme-checkers">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Checkers · {variant === 'modern' ? 'Modern' : 'Classic'}</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} active={game.seat} badges={badges} />
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over
          ? 'Game over'
          : game.isHumanTurn
            ? `${profiles[game.seat!]!.name}, ${mustCapture ? 'you must jump — tap a glowing piece' : 'tap a piece, then where it goes'}`
            : `${profiles[game.seat!]!.name} is thinking…`}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        {variant === 'modern' && <p className="result-sub">Traps are now shown on the board (✹). Open the trap lock to check them.</p>}
      </ResultPanel>
      <div className="board-wrap">
        <CheckersBoard
          state={s}
          profiles={profiles}
          moves={moves}
          onMove={(m) => game.humanMove(game.seat!, m)}
          showTraps={over}
          bottomSeat={bottomSeat}
        />
        {banner && (
          <div key={banner.key} className="banner" role="alert">
            {banner.text}
          </div>
        )}
      </div>
      {variant === 'modern' && <LockBadge lock={lock} mineMap={fair.map} revealed={over} noun="trap" />}
    </main>
  );
}

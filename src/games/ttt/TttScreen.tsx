import { useMemo } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { legalMoves, tttRules, type TttVariant } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'mark' ? 'move' : e.kind === 'win' ? 'win' : e.kind === 'timeout' ? 'timeout' : null;
}

export function TttScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  variant,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  variant: TttVariant;
}) {
  const config = useMemo(() => ({ seats, options: { variant }, timerOn, turnSeconds, soundFor }), [seats, variant, timerOn, turnSeconds]);
  const game = useGame(tttRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const open = new Set(game.isHumanTurn ? legalMoves(s) : []);

  return (
    <main className="play theme-ttt">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Tic Tac Toe</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={game.seat} />
      <TurnTimer boardPulse remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over
          ? 'Game over'
          : game.isHumanTurn
            ? `${profiles[game.seat!]!.name}, get ${s.need} in a row`
            : `${profiles[game.seat!]!.name} is thinking…`}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit} />
      <div className="board-wrap">
        <div className={`t3-board ${s.variant}`} role="grid" aria-label={`${s.size} by ${s.size} board`} style={{ gridTemplateColumns: `repeat(${s.size}, 1fr)`, gridTemplateRows: `repeat(${s.size}, 1fr)` }}>
          {s.cells.map((who, i) => (
            <button
              key={i}
              className={`t3-cell ${open.has(i) ? 'can' : ''} ${s.line.includes(i) ? 'win' : ''} ${s.lastCell === i ? 'last' : ''}`}
              disabled={!open.has(i)}
              aria-label={who === null ? `Empty square ${i + 1}` : `${profiles[who]!.name}'s square`}
              onClick={() => open.has(i) && game.humanMove(game.seat!, i)}
            >
              {who !== null && (
                <span className="t3-mark" style={seatStyle(profiles[who]!)}>
                  <Icon id={profiles[who]!.icon} size={s.size === 3 ? 44 : 24} />
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}

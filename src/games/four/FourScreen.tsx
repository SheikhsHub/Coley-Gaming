import { useMemo } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { COLS, ROWS, fourRules, legalMoves } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'drop' ? 'move' : e.kind === 'win' ? 'win' : null;
}

export function FourScreen({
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
  online?: OnlineHandle;
}) {
  const config = useMemo(() => ({ seats, options: {}, timerOn, turnSeconds, soundFor }), [seats, timerOn, turnSeconds]);
  const game = useGame(fourRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const cols = game.isHumanTurn ? legalMoves(s) : [];
  const drop = (c: number) => cols.includes(c) && game.humanMove(game.seat!, c);

  return (
    <main className="play theme-four">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Four in a Row</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={game.seat} />
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over
          ? 'Game over'
          : game.isHumanTurn
            ? `${profiles[game.seat!]!.name}, tap a column to drop a disc`
            : `${profiles[game.seat!]!.name} is thinking…`}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit} />
      <div className="board-wrap">
        <div className="f4-board" role="grid" aria-label="Four in a Row board" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }}>
          {Array.from({ length: COLS }, (_, c) => (
            <button
              key={c}
              className={`f4-col ${cols.includes(c) ? 'can' : ''}`}
              style={{ gridColumn: c + 1, gridRow: `1 / span ${ROWS}` }}
              disabled={!cols.includes(c)}
              aria-label={`Column ${c + 1}`}
              onClick={() => drop(c)}
            />
          ))}
          {s.cells.map((who, i) => {
            const r = Math.floor(i / COLS);
            const last = s.lastCell === i;
            return (
              <span key={i} className="f4-hole" style={{ gridColumn: (i % COLS) + 1, gridRow: r + 1 }}>
                {who !== null && (
                  <span
                    key={last ? `d${i}` : i}
                    className={`f4-disc ${last ? 'drop' : ''} ${s.line.includes(i) ? 'win' : ''}`}
                    style={{ ...seatStyle(profiles[who]!), ['--rows' as string]: r + 1 }}
                  />
                )}
              </span>
            );
          })}
        </div>
      </div>
    </main>
  );
}

import { useMemo } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import {
  COLS,
  ROWS,
  canPopCol,
  fourRules,
  fourVariant,
  isPopMove,
  legalMoves,
  popMove,
  type FourVariant,
} from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'drop' ? 'move' : e.kind === 'pop' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

export function FourScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  variant = 'classic',
  onExit,
  online,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  variant?: FourVariant;
  onExit: () => void;
  online?: OnlineHandle;
}) {
  const mode = fourVariant(variant);
  const config = useMemo(
    () => ({ seats, options: { variant: mode }, timerOn, turnSeconds, soundFor }),
    [seats, mode, timerOn, turnSeconds],
  );
  const game = useGame(fourRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const moves = game.isHumanTurn ? legalMoves(s) : [];
  const dropCols = moves.filter((m) => !isPopMove(m));
  const drop = (c: number) => dropCols.includes(c) && game.humanMove(game.seat!, c);
  const pop = (c: number) =>
    game.isHumanTurn && game.seat !== null && canPopCol(s, game.seat, c) && game.humanMove(game.seat, popMove(c));

  const isDropOut = s.variant === 'dropout';
  const activeDrops = game.seat !== null ? s.dropsLeft[game.seat] ?? 0 : 0;
  const canPopAny =
    isDropOut &&
    game.isHumanTurn &&
    game.seat !== null &&
    activeDrops > 0 &&
    Array.from({ length: COLS }, (_, c) => c).some((c) => canPopCol(s, game.seat!, c));

  return (
    <main className="play theme-four">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>{isDropOut ? 'Four in a Row · Drop Out' : 'Four in a Row'}</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={game.seat} />
      {isDropOut && (
        <div className="f4-drops-bar" aria-label="Remaining bottom drops">
          {profiles.slice(0, 2).map((p, idx) => (
            <span key={idx} className={`f4-drop-pill ${game.seat === idx && !over ? 'on' : ''}`} style={seatStyle(p)}>
              <span className="f4-drop-dot" aria-hidden="true" />
              {p.name}: <strong>{s.dropsLeft[idx] ?? 0}</strong> {(s.dropsLeft[idx] ?? 0) === 1 ? 'drop' : 'drops'}
            </span>
          ))}
        </div>
      )}
      <TurnTimer boardPulse remaining={game.remaining} total={turnSeconds * 1000} />
      {!over && (
        <p className="turn-line" aria-live="polite">
          {game.isHumanTurn
            ? canPopAny
              ? `${profiles[game.seat!]!.name}, tap a column to drop — or pull a ↓ bottom disc (${activeDrops} left)`
              : `${profiles[game.seat!]!.name}, tap a column to drop a disc`
            : `${profiles[game.seat!]!.name} is thinking…`}
        </p>
      )}
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit} />
      <div className="board-wrap">
        <div className="f4-board" role="grid" aria-label="Four in a Row board" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }}>
          {Array.from({ length: COLS }, (_, c) => (
            <button
              key={c}
              className={`f4-col ${dropCols.includes(c) ? 'can' : ''}`}
              style={{ gridColumn: c + 1, gridRow: `1 / span ${ROWS}` }}
              disabled={!dropCols.includes(c)}
              aria-label={`Column ${c + 1}`}
              onClick={() => drop(c)}
            />
          ))}
          {s.cells.map((who, i) => {
            const r = Math.floor(i / COLS);
            const c = i % COLS;
            const last = s.lastCell === i;
            const shifted = s.lastPopCol === c;
            return (
              <span key={i} className="f4-hole" style={{ gridColumn: c + 1, gridRow: r + 1 }}>
                {who !== null && (
                  <span
                    key={last ? `d${i}` : shifted ? `p${i}-${s.dropsLeft[0]}-${s.dropsLeft[1]}` : i}
                    className={`f4-disc ${last ? 'drop' : ''} ${shifted ? 'shift' : ''} ${s.line.includes(i) ? 'win' : ''}`}
                    style={{ ...seatStyle(profiles[who]!), ['--rows' as string]: r + 1 }}
                  />
                )}
              </span>
            );
          })}
        </div>
        {isDropOut && (
          <div className="f4-pops" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }} aria-label="Pull bottom disc">
            {Array.from({ length: COLS }, (_, c) => {
              const allowed = !over && game.isHumanTurn && game.seat !== null && canPopCol(s, game.seat, c);
              return (
                <button
                  key={c}
                  type="button"
                  className={`f4-pop-btn ${allowed ? 'can' : ''}`}
                  style={allowed && game.seat !== null ? seatStyle(profiles[game.seat]!) : undefined}
                  disabled={!allowed}
                  aria-label={`Drop out column ${c + 1}`}
                  title={allowed ? `Pull bottom disc from column ${c + 1}` : undefined}
                  onClick={() => pop(c)}
                >
                  ↓
                </button>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}

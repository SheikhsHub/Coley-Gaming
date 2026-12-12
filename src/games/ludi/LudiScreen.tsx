import { useMemo, type CSSProperties } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { HOME, HOME_CELLS, SAFE, TRACK_CELLS, YARD_CORNER, cellOf, ludiRules, movable } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'enter':
    case 'move':
    case 'home':
      return 'move';
    case 'capture':
      return 'capture';
    case 'threesixes':
      return 'timeout';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

export function Die({ n, rolling = false }: { n: number | null; rolling?: boolean }) {
  return (
    <span className={`die ${rolling ? 'rolling' : ''}`} role="img" aria-label={n ? `Rolled ${n}` : 'Die'}>
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={n && PIPS[n]!.includes(i) ? 'pip' : ''} />
      ))}
    </span>
  );
}

const at = ([r, c]: [number, number], span = 1): CSSProperties => ({ gridRow: `${r + 1} / span ${span}`, gridColumn: `${c + 1} / span ${span}` });

export function LudiScreen({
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
  const game = useGame(ludiRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const names = profiles.map((p) => p.name);
  const mine = game.isHumanTurn && game.seat !== null;
  const canMove = mine ? movable(s, game.seat!) : [];
  const seatOfArm = (arm: number) => s.arms.indexOf(arm);
  const armStyle = (arm: number): CSSProperties | undefined => {
    const seat = seatOfArm(arm);
    return seat >= 0 ? seatStyle(profiles[seat]!) : undefined;
  };
  const home = (seat: number) => s.pieces[seat]!.filter((p) => p === HOME).length;

  // Pieces sharing a square are nudged apart so all stay tappable.
  const stacks = new Map<string, number>();
  const pieces = s.pieces.flatMap((ps, seat) =>
    ps.map((pos, piece) => {
      const cell = cellOf(s.arms[seat]!, pos, piece);
      const key = cell.join(',');
      const k = stacks.get(key) ?? 0;
      stacks.set(key, k + 1);
      return { seat, piece, pos, cell, k };
    }),
  );

  const ev = game.session.lastEvents;
  const capture = ev.find((e) => e.kind === 'capture');
  const line = over
    ? 'Game over'
    : capture
      ? `${names[capture.seat as number]} sent someone home!`
      : ev.some((e) => e.kind === 'threesixes')
        ? 'Three 6s in a row: turn lost.'
        : ev.some((e) => e.kind === 'nomove')
          ? `No move with a ${s.die}.`
          : mine
            ? s.phase === 'roll'
              ? `${names[game.seat!]}, roll the die`
              : `${names[game.seat!]}, tap a glowing piece to move ${s.die}`
            : `${names[game.seat!]}'s turn`;

  const badges: Record<number, string> = {};
  profiles.forEach((_, i) => (badges[i] = `${home(i)} of 4 home`));

  return (
    <main className="play theme-ludi">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Ludi</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={game.seat} badges={badges} />
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit} />
      <div className="board-wrap">
        <div className="lu-board" role="grid" aria-label="Ludi board">
          {YARD_CORNER.map((c, arm) => (
            <span key={`y${arm}`} className={`lu-yard ${seatOfArm(arm) < 0 ? 'unused' : ''}`} style={{ ...at(c, 6), ...armStyle(arm) }}>
              <span className="lu-yard-in" />
            </span>
          ))}
          {TRACK_CELLS.map((c, i) => {
            const startArm = [0, 13, 26, 39].indexOf(i);
            return (
              <span key={`t${i}`} className={`lu-sq ${SAFE.has(i) ? 'safe' : ''} ${startArm >= 0 ? 'start' : ''}`} style={{ ...at(c), ...(startArm >= 0 ? armStyle(startArm) : {}) }}>
                {SAFE.has(i) && startArm < 0 ? '★' : ''}
              </span>
            );
          })}
          {HOME_CELLS.map((cells, arm) => cells.map((c, i) => <span key={`h${arm}-${i}`} className="lu-sq lane" style={{ ...at(c), ...armStyle(arm) }} />))}
          <span className="lu-centre" style={at([6, 6], 3)} />
          {pieces.map(({ seat, piece, pos, cell, k }) => {
            const can = seat === game.seat && canMove.includes(piece);
            const last = s.last?.seat === seat && s.last.piece === piece;
            return (
              <button
                key={`${seat}-${piece}`}
                className={`lu-piece ${can ? 'can' : ''} ${last ? 'last' : ''}`}
                style={{ ...at(cell), ...seatStyle(profiles[seat]!), ['--k' as string]: k }}
                disabled={!can}
                aria-label={`${names[seat]} piece ${piece + 1}${pos === -1 ? ', in the yard' : pos === HOME ? ', home' : ''}`}
                onClick={() => can && game.humanMove(game.seat!, { kind: 'move', piece })}
              >
                <Icon id={profiles[seat]!.icon} size={14} />
              </button>
            );
          })}
        </div>
      </div>
      {!over && (
        <div className="lu-action">
          <Die n={s.die} />
          {mine && s.phase === 'roll' ? (
            <button className="primary lu-roll" onClick={() => game.humanMove(game.seat!, { kind: 'roll' })}>
              Roll
            </button>
          ) : (
            <p className="note">{mine ? 'Tap a glowing piece.' : `${names[game.seat!]} is playing…`}</p>
          )}
        </div>
      )}
    </main>
  );
}

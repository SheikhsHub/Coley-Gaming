import { useEffect, useState, type CSSProperties } from 'react';
import { colourHex, type PlayerProfile } from '../../ui/players';
import { colOf, rowOf, isDark, type CheckersMove, type CheckersState } from './rules';

export interface CheckersBoardProps {
  state: CheckersState;
  profiles: PlayerProfile[];
  /** Moves the viewer may make now; empty when it is not their turn. */
  moves: CheckersMove[];
  onMove: (m: CheckersMove) => void;
  showTraps?: boolean;
  /** Seat at the bottom of the screen. */
  bottomSeat?: number;
  hintSquares?: number[];
}

export function CheckersBoard({ state, profiles, moves, onMove, showTraps, bottomSeat = 0, hintSquares = [] }: CheckersBoardProps) {
  const [from, setFrom] = useState<number | null>(null);
  const [path, setPath] = useState<number[]>([]);

  // Reset the selection whenever the position changes.
  useEffect(() => {
    setFrom(null);
    setPath([]);
  }, [state]);

  const movable = new Set(moves.map((m) => m.from));
  const candidates = from === null ? [] : moves.filter((m) => m.from === from && path.every((p, i) => m.path[i] === p));
  const targets = new Set(candidates.map((m) => m.path[path.length]).filter((x): x is number => x !== undefined));

  const tap = (sq: number) => {
    if (targets.has(sq)) {
      const nextPath = [...path, sq];
      const remaining = candidates.filter((m) => m.path[path.length] === sq);
      // A capture must run to the end, so a finished path is never a prefix of another.
      if (remaining.length === 1 && remaining[0]!.path.length === nextPath.length) onMove(remaining[0]!);
      else setPath(nextPath);
      return;
    }
    if (movable.has(sq) && path.length === 0) {
      setFrom(sq === from ? null : sq);
      return;
    }
    setFrom(null);
    setPath([]);
  };

  const last = state.lastMove;
  const lastTo = last ? last.path[last.path.length - 1]! : null;
  const order = Array.from({ length: 64 }, (_, i) => (bottomSeat === 0 ? i : 63 - i));
  const flip = bottomSeat === 0 ? 1 : -1;
  const cursor = path.length ? path[path.length - 1]! : from;

  return (
    <div className="ck-board" role="grid" aria-label="Checkers board">
      {order.map((sq) => {
        const dark = isDark(sq);
        const piece = state.board[sq];
        const p = piece ? profiles[piece.seat] : undefined;
        const isTrap = showTraps && state.trapMap.includes(sq);
        const slide =
          last && sq === lastTo
            ? ({ '--dx': (colOf(last.from) - colOf(sq)) * flip, '--dy': (rowOf(last.from) - rowOf(sq)) * flip } as CSSProperties)
            : undefined;
        return (
          <button
            key={sq}
            className={[
              'ck-sq',
              dark ? 'dark' : 'light',
              targets.has(sq) ? 'target' : '',
              sq === cursor ? 'selected' : '',
              dark && last && (sq === last.from || sq === lastTo) ? 'last' : '',
              hintSquares.includes(sq) ? 'hint' : '',
            ].join(' ')}
            disabled={!dark}
            onClick={() => tap(sq)}
            aria-label={`Row ${8 - rowOf(sq)}, column ${colOf(sq) + 1}${p ? `, ${p.name}${piece!.king ? ' king' : ''}` : ''}${
              movable.has(sq) ? ', can move' : ''
            }`}
          >
            {last?.captures.includes(sq) && <span className="ck-ghost" key={`g${last.from}-${lastTo}`} />}
            {piece && p && (
              <span
                key={sq === lastTo ? `m${last!.from}-${lastTo}` : undefined}
                className={`ck-piece ${piece.king ? 'king' : ''} ${slide ? 'slide' : ''} ${movable.has(sq) ? 'movable' : ''} ${
                  state.frozen[piece.seat] === sq ? 'frozen' : ''
                }`}
                style={{ '--mark': colourHex(p.colour), ...slide } as CSSProperties}
              >
                {piece.king && <span className="ck-crown">★</span>}
                {state.frozen[piece.seat] === sq && <span className="ck-ice">❄</span>}
              </span>
            )}
            {isTrap && <span className={`ck-trap ${state.traps.includes(sq) ? '' : 'spent'}`}>✹</span>}
            {targets.has(sq) && <span className="ck-dot" />}
          </button>
        );
      })}
    </div>
  );
}

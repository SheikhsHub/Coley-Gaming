import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { colourHex, type PlayerProfile } from '../../ui/players';
import { colOf, rowOf, isDark, sameMove, type CheckersMove, type CheckersState } from './rules';

/** Milliseconds per hop when a move is shown. */
const HOP_MS = 260;

export interface CheckersBoardProps {
  state: CheckersState;
  profiles: PlayerProfile[];
  /** Moves the viewer may make now; empty when it is not their turn. */
  moves: CheckersMove[];
  onMove: (m: CheckersMove) => void;
  /** Mine squares this viewer may see (their own, or all at the end). */
  mines?: number[];
  /** Planting: squares that may be picked, the picks so far, and the tap handler. */
  plant?: { allowed: number[]; picked: number[]; onTap: (sq: number) => void };
  /** Seat at the bottom of the screen. */
  bottomSeat?: number;
  hintSquares?: number[];
}

export function CheckersBoard({ state, profiles, moves, onMove, mines = [], plant, bottomSeat = 0, hintSquares = [] }: CheckersBoardProps) {
  const [from, setFrom] = useState<number | null>(null);
  const [path, setPath] = useState<number[]>([]);
  // The move this device just sent: when it comes back, only the hops not yet shown are animated.
  const sent = useRef<{ move: CheckersMove; shown: number } | null>(null);

  // Reset the selection whenever the position changes.
  useEffect(() => {
    setFrom(null);
    setPath([]);
  }, [state]);

  const movable = new Set(moves.map((m) => m.from));
  const candidates = from === null ? [] : moves.filter((m) => m.from === from && path.every((p, i) => m.path[i] === p));
  const targets = new Set(candidates.map((m) => m.path[path.length]).filter((x): x is number => x !== undefined));

  const tap = (sq: number) => {
    if (plant) {
      plant.onTap(sq);
      return;
    }
    if (targets.has(sq)) {
      const nextPath = [...path, sq];
      const remaining = candidates.filter((m) => m.path[path.length] === sq);
      // A capture must run to the end, so a finished path is never a prefix of another.
      if (remaining.length === 1 && remaining[0]!.path.length === nextPath.length) {
        sent.current = { move: remaining[0]!, shown: path.length };
        onMove(remaining[0]!);
      } else setPath(nextPath);
      return;
    }
    if (movable.has(sq) && path.length === 0) {
      setFrom(sq === from ? null : sq);
      return;
    }
    setFrom(null);
    setPath([]);
  };

  // Mid-jump: show the piece where it has got to, and the pieces it has jumped as taken.
  const board = state.board.slice();
  let taken: number[] = [];
  if (from !== null && path.length > 0) {
    const piece = board[from]!;
    board[from] = null;
    board[path[path.length - 1]!] = piece;
    taken = candidates[0]?.captures.slice(0, path.length) ?? [];
    for (const sq of taken) board[sq] = null;
  }

  const last = state.lastMove;
  const lastTo = last ? last.path[last.path.length - 1]! : null;
  const order = Array.from({ length: 64 }, (_, i) => (bottomSeat === 0 ? i : 63 - i));
  const flip = bottomSeat === 0 ? 1 : -1;
  const cursor = path.length ? path[path.length - 1]! : from;
  // After a move the turn has passed, so the seat to move is the one whose pieces were jumped;
  // mid-jump it is the viewer's opponent.
  const victimSeat = path.length ? (state.turn + 1) % 2 : state.turn;
  const victimColour = colourHex(profiles[victimSeat]?.colour ?? profiles[0]!.colour);

  // The last move is animated hop by hop along its route (skipping hops this device already showed).
  const shown = sent.current && last && sameMove(sent.current.move, last) ? sent.current.shown : 0;
  const route = last ? [last.from, ...last.path].slice(shown) : [];
  const moving = useRef<HTMLSpanElement | null>(null);
  const moveKey = last ? `${last.from}-${last.path.join('.')}-${state.board.filter(Boolean).length}` : '';
  useLayoutEffect(() => {
    const el = moving.current;
    sent.current = null;
    if (!el || route.length < 2 || typeof el.animate !== 'function') return;
    const end = route[route.length - 1]!;
    const frames = route.map((sq) => ({
      transform: `translate(${(colOf(sq) - colOf(end)) * flip * 128}%, ${(rowOf(sq) - rowOf(end)) * flip * 128}%)`,
    }));
    el.animate(frames, { duration: HOP_MS * (route.length - 1), easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' });
    // Runs only when a new move arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveKey]);

  return (
    <div className={`ck-board ${plant ? 'planting' : ''}`} role="grid" aria-label="Checkers board">
      {order.map((sq) => {
        const dark = isDark(sq);
        const piece = board[sq];
        const p = piece ? profiles[piece.seat] : undefined;
        const blown = state.blown.includes(sq);
        const picked = plant?.picked.includes(sq) ?? false;
        const showMine = blown || mines.includes(sq) || picked;
        const pickable = plant?.allowed.includes(sq) ?? false;
        // Jumped pieces fade as the moving piece passes them.
        const jumpIdx = last ? last.captures.indexOf(sq) : -1;
        const ghost = jumpIdx >= shown;
        const shielded = !!piece && state.shielded[piece.seat] === sq;
        return (
          <button
            key={sq}
            className={[
              'ck-sq',
              dark ? 'dark' : 'light',
              targets.has(sq) ? 'target' : '',
              sq === cursor ? 'selected' : '',
              dark && last && !plant && (sq === last.from || sq === lastTo) ? 'last' : '',
              hintSquares.includes(sq) ? 'hint' : '',
              pickable ? 'pickable' : '',
              picked ? 'picked' : '',
            ].join(' ')}
            disabled={!dark || (plant ? !pickable : false)}
            onClick={() => tap(sq)}
            aria-label={`Row ${8 - rowOf(sq)}, column ${colOf(sq) + 1}${p ? `, ${p.name}${piece!.king ? ' king' : ''}` : ''}${
              shielded ? ', shielded' : ''
            }${showMine ? (blown ? ', spent mine' : ', mine') : ''}${movable.has(sq) ? ', can move' : ''}`}
          >
            {ghost && (
              <span
                className="ck-ghost"
                key={`g${moveKey}`}
                style={{ animationDelay: `${(jumpIdx - shown + 0.5) * HOP_MS}ms`, '--mark': victimColour } as CSSProperties}
              />
            )}
            {taken.includes(sq) && <span className="ck-ghost held" style={{ '--mark': victimColour } as CSSProperties} />}
            {piece && p && (
              <span
                key={sq === lastTo ? `m${moveKey}` : undefined}
                ref={sq === lastTo && path.length === 0 ? moving : undefined}
                className={`ck-piece ${piece.king ? 'king' : ''} ${movable.has(sq) ? 'movable' : ''} ${shielded ? 'shielded' : ''}`}
                style={{ '--mark': colourHex(p.colour) } as CSSProperties}
              >
                {piece.king && <span className="ck-crown">★</span>}
                {shielded && <span className="ck-shield">🛡</span>}
              </span>
            )}
            {showMine && <span className={`ck-mine ${blown ? 'spent' : ''}`}>✹</span>}
            {targets.has(sq) && <span className="ck-dot" />}
          </button>
        );
      })}
    </div>
  );
}

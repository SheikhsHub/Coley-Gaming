import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { PlayerProfile } from '../../ui/players';
import { colOf, rowOf, isDark, sameMove, type CheckersMove, type CheckersState } from './rules';

/** Milliseconds per hop when a move is shown. */
const HOP_MS = 260;

export type CheckersBoardLook = 'rose' | 'walnut' | 'contrast';
export type CheckersPieceColour = 'pink' | 'yellow' | 'black' | 'red';

export const CHECKERS_BOARD_LOOKS: readonly { id: CheckersBoardLook; label: string; light: string; dark: string }[] = [
  { id: 'rose', label: 'Rose & Gray', light: '#f5f1e8', dark: 'var(--sk-deep)' },
  { id: 'walnut', label: 'Walnut & Ivory', light: '#f6efe2', dark: '#7b5239' },
  { id: 'contrast', label: 'Black & White', light: '#f5f1e8', dark: '#142b36' },
];

export const CHECKERS_PIECE_COLOURS: readonly { id: CheckersPieceColour; label: string; hex: string }[] = [
  { id: 'pink', label: 'Pink', hex: '#e8478b' },
  { id: 'yellow', label: 'Yellow', hex: '#e8b84b' },
  { id: 'black', label: 'Black', hex: '#1e1d23' },
  { id: 'red', label: 'Red', hex: '#c92a37' },
];

export function checkersPieceHex(colour: CheckersPieceColour): string {
  return CHECKERS_PIECE_COLOURS.find((choice) => choice.id === colour)!.hex;
}

export function defaultPieceColours(profiles: readonly PlayerProfile[]): [CheckersPieceColour, CheckersPieceColour] {
  const mapColour = (id: string | undefined): CheckersPieceColour | null => {
    if (id === 'pink') return 'pink';
    if (id === 'gold' || id === 'yellow') return 'yellow';
    if (id === 'black' || id === 'slate' || id === 'navy') return 'black';
    if (id === 'red' || id === 'orange') return 'red';
    return null;
  };
  const first = mapColour(profiles[0]?.colour) ?? 'pink';
  const mappedSecond = mapColour(profiles[1]?.colour);
  const second = mappedSecond && mappedSecond !== first
    ? mappedSecond
    : first === 'yellow' ? 'black' : 'yellow';
  return [first, second];
}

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
  /** Board colour theme, independent of piece colours. */
  boardLook?: CheckersBoardLook;
  /** Distinct piece colours for Seat 0 and Seat 1. */
  pieceColours?: [CheckersPieceColour, CheckersPieceColour];
  /** True when the active player has a compulsory capture. */
  mustCapture?: boolean;
  guide?: boolean;
  huff?: { onTap: (sq: number) => void };
}

export function CheckersBoard({
  state,
  profiles,
  moves,
  onMove,
  mines = [],
  plant,
  bottomSeat = 0,
  hintSquares = [],
  boardLook = 'rose',
  pieceColours,
  mustCapture = false,
  guide = true,
  huff,
}: CheckersBoardProps) {
  const [from, setFrom] = useState<number | null>(null);
  const [path, setPath] = useState<number[]>([]);
  // The move this device just sent: when it comes back, only the hops not yet shown are animated.
  const sent = useRef<{ move: CheckersMove; shown: number } | null>(null);

  // Reset the selection whenever the position changes.
  useEffect(() => {
    setFrom(null);
    setPath([]);
  }, [state.lastMove?.from, state.lastMove?.path.join('.'), state.board.filter(Boolean).length, state.turn, state.phase, state.result.kind, Boolean(huff)]);

  const resolvedColours = pieceColours ?? defaultPieceColours(profiles);
  const colourOfSeat = (seat: number): CheckersPieceColour => resolvedColours[seat === 1 ? 1 : 0];
  const hexOfSeat = (seat: number): string => checkersPieceHex(colourOfSeat(seat));

  const movable = new Set(moves.map((m) => m.from));
  const candidates = from === null ? [] : moves.filter((m) => m.from === from && path.every((p, i) => m.path[i] === p));
  const exactMatch = path.length > 0 ? candidates.find((m) => m.path.length === path.length) ?? null : null;
  const targets = new Set(candidates.map((m) => m.path[path.length]).filter((x): x is number => x !== undefined));
  const mapping = from !== null && path.length > 0;

  const commitMove = (chosen: CheckersMove) => {
    // Animate the entire mapped route hop-by-hop from start to finish so the computer executes it smoothly.
    sent.current = { move: chosen, shown: 0 };
    setFrom(null);
    setPath([]);
    onMove(chosen);
  };

  const tap = (sq: number) => {
    if (plant) {
      plant.onTap(sq);
      return;
    }
    if (huff) {
      huff.onTap(sq);
      return;
    }
    if (targets.has(sq)) {
      const nextPath = [...path, sq];
      const remaining = candidates.filter((m) => m.path[path.length] === sq);
      // Execute immediately when the route reaches its final landing square; otherwise keep mapping hops.
      if (remaining.length === 1 && remaining[0]!.path.length === nextPath.length) {
        commitMove(remaining[0]!);
      } else {
        setPath(nextPath);
      }
      return;
    }
    // Tapping the latest mapped waypoint again steps back one hop.
    if (mapping && path[path.length - 1] === sq) {
      setPath((prev) => prev.slice(0, -1));
      return;
    }
    if (movable.has(sq) && path.length === 0) {
      setFrom(sq === from ? null : sq);
      return;
    }
    if (!guide && path.length > 0) return;
    setFrom(null);
    setPath([]);
  };

  // While mapping a multi-jump route, keep the piece poised at `from` and mark planned captures & waypoints.
  const board = state.board.slice();
  const plannedCaptures: number[] = mapping ? (candidates[0]?.captures.slice(0, path.length) ?? []) : [];

  const last = state.lastMove;
  const lastTo = last ? last.path[last.path.length - 1]! : null;
  const order = Array.from({ length: 64 }, (_, i) => (bottomSeat === 0 ? i : 63 - i));
  const flip = bottomSeat === 0 ? 1 : -1;
  const cursor = path.length ? path[path.length - 1]! : from;
  const victimSeat = mapping ? (state.turn + 1) % 2 : state.turn;
  const victimColour = hexOfSeat(victimSeat);

  // Build SVG coordinates for the mapped jump trail (in 0..800 board viewBox).
  const sqCenter = (sq: number): [number, number] => {
    const r = bottomSeat === 0 ? rowOf(sq) : 7 - rowOf(sq);
    const c = bottomSeat === 0 ? colOf(sq) : 7 - colOf(sq);
    return [c * 100 + 50, r * 100 + 50];
  };
  const trailPoints = mapping && from !== null ? [from, ...path].map(sqCenter) : [];

  // The last move is animated hop by hop along its route.
  const shown = sent.current && last && sameMove(sent.current.move, last) ? sent.current.shown : 0;
  const route = last ? [last.from, ...last.path].slice(shown) : [];
  const moving = useRef<HTMLSpanElement | null>(null);
  const moveKey = last ? `${last.from}-${last.path.join('.')}` : '';
  useLayoutEffect(() => {
    const el = moving.current;
    sent.current = null;
    const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !el || route.length < 2 || typeof el.animate !== 'function') return;
    const end = route[route.length - 1]!;
    const frames = route.map((sq) => ({
      transform: `translate(${(colOf(sq) - colOf(end)) * flip * 128}%, ${(rowOf(sq) - rowOf(end)) * flip * 128}%)`,
    }));
    el.animate(frames, { duration: HOP_MS * (route.length - 1), easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' });
    // Runs only when a new move arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveKey]);

  return (
    <div className="ck-board-shell">
      <div
        className={`ck-board ck-look-${boardLook} ${plant ? 'planting' : ''} ${mustCapture ? 'must-capture' : ''} ${mapping ? 'is-mapping' : ''}`}
        data-board-look={boardLook}
        role="grid"
        aria-label="Flying Kings board"
      >
        {trailPoints.length >= 2 && (
          <svg className="ck-trail-svg" viewBox="0 0 800 800" aria-hidden="true">
            <polyline
              points={trailPoints.map(([x, y]) => `${x},${y}`).join(' ')}
              fill="none"
              style={{ stroke: 'var(--sk-cta)' }}
              strokeWidth="12"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="20 14"
            />
          </svg>
        )}
        {order.map((sq) => {
          const dark = isDark(sq);
          const piece = board[sq];
          const p = piece ? profiles[piece.seat] : undefined;
          const pColour = piece ? colourOfSeat(piece.seat) : null;
          const blown = state.blown.includes(sq);
          const picked = plant?.picked.includes(sq) ?? false;
          const showMine = blown || mines.includes(sq) || picked;
          const pickable = plant?.allowed.includes(sq) ?? false;
          // Jumped pieces fade as the moving piece passes them.
          const jumpIdx = last ? last.captures.indexOf(sq) : -1;
          const ghost = jumpIdx >= shown;
          const shielded = !!piece && state.shielded[piece.seat] === sq;
          const canMoveSq = guide && movable.has(sq);
          const forcedJumpSq = mustCapture && canMoveSq;
          const waypointIdx = mapping ? path.indexOf(sq) : -1;
          const plannedVictim = plannedCaptures.includes(sq);
          const showTargetDot = (guide || mapping) && targets.has(sq);
          return (
            <button
              key={sq}
              className={[
                'ck-sq',
                dark ? 'dark' : 'light',
                showTargetDot ? 'target' : '',
                sq === cursor || (mapping && sq === from) ? `selected ${pColour === 'yellow' ? 'sel-yellow' : ''}` : '',
                waypointIdx >= 0 ? 'mapped-waypoint' : '',
                forcedJumpSq ? 'forced-jump' : '',
                guide && dark && last && !plant && (sq === last.from || sq === lastTo) ? 'last' : '',
                hintSquares.includes(sq) ? 'hint' : '',
                pickable ? 'pickable' : '',
                picked ? 'picked' : '',
              ].join(' ')}
              disabled={!dark || (plant ? !pickable : false)}
              onClick={() => tap(sq)}
              aria-label={`Row ${8 - rowOf(sq)}, column ${colOf(sq) + 1}${p ? `, ${p.name}${piece!.king ? ' king' : ''}` : ''}${
                shielded ? ', shielded' : ''
              }${showMine ? (blown ? ', spent mine' : ', mine') : ''}${forcedJumpSq ? ', must jump' : canMoveSq ? ', can move' : ''}${
                waypointIdx >= 0 ? `, jump stop ${waypointIdx + 1}` : ''
              }${showTargetDot ? ', legal destination' : ''}`}
            >
              {ghost && (
                <span
                  className="ck-ghost"
                  key={`g${moveKey}`}
                  style={{ animationDelay: `${(jumpIdx - shown + 0.5) * HOP_MS}ms`, '--mark': victimColour } as CSSProperties}
                />
              )}
              {piece && p && pColour && (
                <span
                  key={sq === lastTo ? `m${moveKey}` : undefined}
                  ref={sq === lastTo && !mapping ? moving : undefined}
                  className={`ck-piece ck-c-${pColour} ck-pat-${piece.seat} ${piece.king ? 'king' : ''} ${canMoveSq ? 'movable' : ''} ${forcedJumpSq ? 'must-jump' : ''} ${shielded ? 'shielded' : ''} ${plannedVictim ? 'planned-capture' : ''}`}
                  data-piece-colour={pColour}
                  data-piece-pattern={piece.seat === 0 ? 'diamond-ring' : 'ridge-dot'}
                  style={{ '--mark': hexOfSeat(piece.seat) } as CSSProperties}
                >
                  {!piece.king && (
                    <span className="ck-emblem" aria-hidden>
                      {piece.seat === 0 ? '◆' : '○'}
                    </span>
                  )}
                  {piece.king && (
                    <span className="ck-crown" aria-hidden>
                      ♛
                    </span>
                  )}
                  {shielded && <span className="ck-shield">🛡</span>}
                </span>
              )}
              {waypointIdx >= 0 && (
                <span className="ck-waypoint-badge" aria-hidden="true">
                  {waypointIdx + 1}
                </span>
              )}
              {showMine && <span className={`ck-mine ${blown ? 'spent' : ''}`}>✹</span>}
              {showTargetDot && <span className="ck-dot" aria-hidden />}
            </button>
          );
        })}
      </div>
      {mapping && (
        <div className="ck-map-bar" role="status" aria-live="polite">
          <span>
            Jump route: <b>{path.length}</b> {path.length === 1 ? 'hop' : 'hops'} mapped — tap next landing square
          </span>
          <div className="ck-map-actions">
            {exactMatch && (
              <button type="button" className="primary ck-map-go" onClick={() => commitMove(exactMatch)}>
                Execute
              </button>
            )}
            <button type="button" className="secondary" onClick={() => setPath((prev) => prev.slice(0, -1))}>
              Undo hop
            </button>
            <button type="button" className="ghost" onClick={() => { setFrom(null); setPath([]); }}>
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

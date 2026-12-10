import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { PIECES, SIZE, anchors, cellsOf, flip, idx, orientation, rotateCw, whyIllegal, type CorneredState, type PlaceMove } from './rules';

export const COLOUR_HEX = ['#2563eb', '#f59e0b', '#dc2626', '#16a34a'] as const;
export const COLOUR_NAME = ['Blue', 'Yellow', 'Red', 'Green'] as const;

const CELL = 20;
const PAD = 6;
const VIEW = SIZE * CELL + PAD * 2;

/** The cell of a shape nearest its middle; the pointer holds the piece there. */
function pivot(cells: readonly (readonly [number, number])[]): [number, number] {
  const h = Math.max(...cells.map((c) => c[0]));
  const w = Math.max(...cells.map((c) => c[1]));
  let best = cells[0]!;
  let d = Infinity;
  for (const c of cells) {
    const dd = (c[0] - h / 2) ** 2 + (c[1] - w / 2) ** 2;
    if (dd < d) {
      d = dd;
      best = c;
    }
  }
  return [best[0], best[1]];
}

export function PieceIcon({ piece, o = 0, colour, size = 54 }: { piece: number; o?: number; colour: string; size?: number }) {
  const cells = orientation(piece, o);
  const h = Math.max(...cells.map((c) => c[0])) + 1;
  const w = Math.max(...cells.map((c) => c[1])) + 1;
  const n = Math.max(h, w, 3);
  return (
    <svg viewBox={`0 0 ${n * 10} ${n * 10}`} width={size} height={size} aria-hidden>
      <g transform={`translate(${((n - w) * 10) / 2} ${((n - h) * 10) / 2})`}>
        {cells.map(([r, c]) => (
          <rect key={`${r}-${c}`} x={c * 10 + 0.5} y={r * 10 + 0.5} width={9} height={9} rx={1.5} fill={colour} />
        ))}
      </g>
    </svg>
  );
}

/**
 * Board, piece tray and controls for placing one piece. Used by the game,
 * the coached practice game and the tutorial.
 */
export function Placer({
  state,
  colour,
  active,
  onPlace,
  hint = [],
  target = [],
  check,
}: {
  state: CorneredState;
  colour: number;
  /** False while someone else (or the computer) is moving. */
  active: boolean;
  onPlace: (m: PlaceMove) => void;
  hint?: number[];
  /** Outline the squares the tutorial wants covered. */
  target?: number[];
  /** Extra rule from the tutorial; returns a reason when the move is not wanted. */
  check?: (m: PlaceMove) => string | null;
}) {
  const [piece, setPiece] = useState<number | null>(null);
  const [o, setO] = useState(0);
  const [at, setAt] = useState<[number, number] | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ moved: boolean; startKey: string | null } | null>(null);

  // A new turn or colour clears the selection.
  useEffect(() => {
    setPiece(null);
    setAt(null);
  }, [colour, state.moves]);

  const move: PlaceMove | null = useMemo(() => {
    if (piece === null || !at) return null;
    const [pr, pc] = pivot(orientation(piece, o));
    return { kind: 'place', piece, orient: o, row: at[0] - pr, col: at[1] - pc };
  }, [piece, o, at]);
  const reason = move ? (whyIllegal(state, colour, move) ?? check?.(move) ?? null) : null;
  const legal = !!move && reason === null;
  const ghost = move ? orientation(move.piece, move.orient).map(([r, c]) => [move.row + r, move.col + c] as const) : [];
  const corners = active ? anchors(state, colour) : [];
  const targetSet = new Set(target);
  const hintSet = new Set(hint);

  const cellAt = (clientX: number, clientY: number): [number, number] | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * VIEW - PAD;
    const y = ((clientY - r.top) / r.height) * VIEW - PAD;
    const c = Math.floor(x / CELL);
    const row = Math.floor(y / CELL);
    return row >= 0 && row < SIZE && c >= 0 && c < SIZE ? [row, c] : null;
  };

  const place = () => {
    if (legal && move && active) {
      onPlace(move);
      setPiece(null);
      setAt(null);
    }
  };

  const onBoardDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (!active || piece === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const cell = cellAt(e.clientX, e.clientY);
    drag.current = { moved: false, startKey: at ? at.join(',') : null };
    if (cell && cell.join(',') !== drag.current.startKey) {
      drag.current.moved = true;
      setAt(cell);
    }
  };
  const onBoardMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!active || piece === null) return;
    // Mouse: the piece follows the pointer. Touch: it follows a drag.
    if (!drag.current && e.pointerType !== 'mouse') return;
    const cell = cellAt(e.clientX, e.clientY);
    if (cell && (!at || cell[0] !== at[0] || cell[1] !== at[1])) {
      if (drag.current) drag.current.moved = true;
      setAt(cell);
    }
  };
  const onBoardUp = () => {
    const d = drag.current;
    drag.current = null;
    // Tapping the piece where it already sits places it.
    if (d && !d.moved) place();
  };

  // Drag a piece from the tray onto the board.
  const trayDown = (p: number, e: RPointerEvent<HTMLButtonElement>) => {
    if (!active) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    const mv = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 12) {
        dragging = true;
        if (piece !== p) {
          setPiece(p);
          setO(0);
        }
      }
      if (dragging) {
        const cell = cellAt(ev.clientX, ev.clientY);
        if (cell) setAt(cell);
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      if (dragging) return;
      // Tap: select, or rotate if already selected.
      if (piece === p) setO((x) => rotateCw(x));
      else {
        setPiece(p);
        setO(0);
      }
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  };

  const hex = COLOUR_HEX[colour]!;
  const left = PIECES.map((_, p) => p).filter((p) => state.remaining[colour]![p]);

  return (
    <div className="cn-placer">
      <svg
        ref={svgRef}
        className={`cn-board ${active && piece !== null ? 'placing' : ''}`}
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        role="img"
        aria-label="Cornered board, 20 by 20"
        onPointerDown={onBoardDown}
        onPointerMove={onBoardMove}
        onPointerUp={onBoardUp}
        onPointerCancel={() => (drag.current = null)}
      >
        <rect x={0} y={0} width={VIEW} height={VIEW} rx={10} className="cn-frame" />
        {state.board.map((v, i) => {
          const r = Math.floor(i / SIZE);
          const c = i % SIZE;
          const last = state.lastMove?.cells.includes(i);
          return (
            <rect
              key={i}
              x={PAD + c * CELL + 0.75}
              y={PAD + r * CELL + 0.75}
              width={CELL - 1.5}
              height={CELL - 1.5}
              rx={3}
              className={`cn-cell ${v === null ? '' : 'filled'} ${last ? 'last' : ''} ${targetSet.has(i) ? 'target' : ''}`}
              style={v === null ? undefined : { fill: COLOUR_HEX[v] }}
            />
          );
        })}
        {[0, 1, 2, 3].map((k) => {
          const [r, c] = [k < 2 ? 0 : SIZE - 1, k === 0 || k === 3 ? 0 : SIZE - 1];
          return state.board[idx(r, c)] === null && k < state.colours ? (
            <rect key={`corner${k}`} x={PAD + c * CELL + 3} y={PAD + r * CELL + 3} width={CELL - 6} height={CELL - 6} rx={3} fill="none" stroke={COLOUR_HEX[k]} strokeWidth={2.5} />
          ) : null;
        })}
        {corners.map((i) => (
          <circle key={`a${i}`} cx={PAD + (i % SIZE) * CELL + CELL / 2} cy={PAD + Math.floor(i / SIZE) * CELL + CELL / 2} r={hintSet.has(i) ? 6 : 3.2} className={`cn-anchor ${hintSet.has(i) ? 'hint' : ''}`} style={{ fill: hex }} />
        ))}
        {ghost.map(([r, c]) => (
          <rect
            key={`g${r}-${c}`}
            x={PAD + c * CELL + 1}
            y={PAD + r * CELL + 1}
            width={CELL - 2}
            height={CELL - 2}
            rx={3}
            className={`cn-ghost ${legal ? 'ok' : 'bad'}`}
            style={{ fill: hex }}
          />
        ))}
      </svg>

      {active && (
        <>
          <p className={`cn-why ${legal ? 'ok' : ''}`} aria-live="polite">
            {piece === null
              ? 'Pick a piece below. Tap it again to rotate, or drag it onto the board.'
              : !move
                ? 'Tap or drag on the board to position the piece.'
                : legal
                  ? 'Fits! Tap it again or press Place.'
                  : reason}
          </p>
          <div className="cn-controls">
            <button className="sk-btn" disabled={piece === null} onClick={() => setO((x) => rotateCw(x))} aria-label="Rotate">
              ⟳ Rotate
            </button>
            <button className="sk-btn" disabled={piece === null} onClick={() => setO((x) => flip(x))} aria-label="Flip">
              ⇋ Flip
            </button>
            <button className="primary cn-place" disabled={!legal} onClick={place}>
              Place
            </button>
          </div>
          <div className="cn-tray" role="listbox" aria-label={`${COLOUR_NAME[colour]} pieces`}>
            {left.map((p) => (
              <button
                key={p}
                role="option"
                aria-selected={piece === p}
                aria-label={`${PIECES[p]!.length}-square piece`}
                className={`cn-piece ${piece === p ? 'on' : ''}`}
                onPointerDown={(e) => trayDown(p, e)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') piece === p ? setO((x) => rotateCw(x)) : (setPiece(p), setO(0));
                }}
              >
                <PieceIcon piece={p} o={piece === p ? o : 0} colour={hex} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export { cellsOf };

import type { GoState } from './rules';

const CELL = 40;
const PAD = 30;

const STAR: Record<number, number[]> = { 9: [2, 6, 4], 13: [3, 9, 6], 19: [3, 9, 15] };

export interface GoBoardProps {
  state: GoState;
  /** Points the viewer may play now (empty when not their turn). */
  legal: number[];
  onPlay: (point: number) => void;
  hint?: number[];
  /** Shade territory (end of game). */
  showOwner?: boolean;
}

export function GoBoard({ state, legal, onPlay, hint = [], showOwner }: GoBoardProps) {
  const n = state.size;
  const size = PAD * 2 + CELL * (n - 1);
  const pos = (p: number) => ({ x: PAD + (p % n) * CELL, y: PAD + Math.floor(p / n) * CELL });
  const legalSet = new Set(legal);
  const last = state.lastMove?.kind === 'place' ? state.lastMove.point : null;
  const stars = STAR[n]!;
  const starPts =
    n === 9 ? [[2, 2], [2, 6], [6, 2], [6, 6], [4, 4]] : stars.flatMap((r) => stars.map((c) => [r, c] as [number, number]));
  const captured = new Set<number>();
  if (state.prevBoard && last !== null) state.prevBoard.forEach((v, i) => v !== null && state.board[i] === null && captured.add(i));

  return (
    <svg className={`go-board size-${n}`} viewBox={`0 0 ${size} ${size}`} role="grid" aria-label={`Go board ${n} by ${n}`}>
      <rect x={4} y={4} width={size - 8} height={size - 8} rx={14} className="go-wood" />
      {Array.from({ length: n }, (_, i) => (
        <g key={i}>
          <line x1={PAD} y1={PAD + i * CELL} x2={PAD + (n - 1) * CELL} y2={PAD + i * CELL} className="go-line" />
          <line x1={PAD + i * CELL} y1={PAD} x2={PAD + i * CELL} y2={PAD + (n - 1) * CELL} className="go-line" />
        </g>
      ))}
      {starPts.map(([r, c]) => (
        <circle key={`${r}-${c}`} cx={PAD + c! * CELL} cy={PAD + r! * CELL} r={4} className="go-star" />
      ))}
      {state.board.map((v, p) => {
        const { x, y } = pos(p);
        const can = legalSet.has(p);
        const owner = showOwner && v === null ? state.score?.owner[p] : null;
        return (
          <g
            key={p}
            className={`go-pt ${can ? 'can' : ''} ${hint.includes(p) ? 'hint' : ''}`}
            onClick={() => can && onPlay(p)}
            role="button"
            tabIndex={can ? 0 : -1}
            onKeyDown={(e) => can && (e.key === 'Enter' || e.key === ' ') && onPlay(p)}
            aria-label={`Row ${Math.floor(p / n) + 1}, column ${(p % n) + 1}${v === 0 ? ', black' : v === 1 ? ', white' : ''}`}
          >
            <rect x={x - CELL / 2} y={y - CELL / 2} width={CELL} height={CELL} className="go-hit" />
            {captured.has(p) && <circle cx={x} cy={y} r={17} className={`go-ghost ${state.prevBoard![p] === 0 ? 'b' : 'w'}`} />}
            {v !== null && <circle cx={x} cy={y} r={18} className={`go-stone ${v === 0 ? 'b' : 'w'} ${p === last ? 'drop' : ''}`} />}
            {p === last && <circle cx={x} cy={y} r={6} className={`go-last ${v === 0 ? 'on-b' : 'on-w'}`} />}
            {can && <circle cx={x} cy={y} r={16} className={`go-preview ${state.turn === 0 ? 'b' : 'w'}`} />}
            {owner !== null && owner !== undefined && <rect x={x - 7} y={y - 7} width={14} height={14} rx={2} className={`go-terr ${owner === 0 ? 'b' : 'w'}`} />}
          </g>
        );
      })}
    </svg>
  );
}

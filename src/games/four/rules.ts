/**
 * Four in a Row: 7 columns × 6 rows, two players. Drop a disc into a column;
 * it falls to the lowest empty cell. Four of your discs in a line (across,
 * down or diagonal) wins. A full board with no line is a draw. Seat 0 starts.
 *
 * Cells are 0–41 (row*7+col), row 0 at the top.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt } from '../../engine/rng';

export const COLS = 7;
export const ROWS = 6;

export interface FourState {
  /** Seat number per cell, or null. */
  cells: (Seat | null)[];
  turn: Seat;
  lastCell: number | null;
  /** The four winning cells once someone has won. */
  line: number[];
  result: GameStatus;
}

/** The column to drop into, 0–6. */
export type FourMove = number;

export function createState(): FourState {
  return { cells: Array(COLS * ROWS).fill(null), turn: 0, lastCell: null, line: [], result: { kind: 'playing' } };
}

/** The cell a disc dropped in `col` lands on, or -1 if the column is full. */
export function dropCell(cells: readonly (Seat | null)[], col: number): number {
  for (let r = ROWS - 1; r >= 0; r--) if (cells[r * COLS + col] === null) return r * COLS + col;
  return -1;
}

export function legalMoves(s: FourState, seat: Seat = s.turn): FourMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  return Array.from({ length: COLS }, (_, c) => c).filter((c) => s.cells[c] === null);
}

const DIRS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
] as const;

/** The winning line through `cell`, if its disc makes four. */
export function lineThrough(cells: readonly (Seat | null)[], cell: number): number[] {
  const who = cells[cell];
  if (who === null || who === undefined) return [];
  const r0 = Math.floor(cell / COLS);
  const c0 = cell % COLS;
  for (const [dr, dc] of DIRS) {
    const line = [cell];
    for (const sign of [1, -1]) {
      let r = r0 + dr * sign;
      let c = c0 + dc * sign;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && cells[r * COLS + c] === who) {
        line.push(r * COLS + c);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= 4) return line.sort((a, b) => a - b);
  }
  return [];
}

export function applyMove(state: FourState, seat: Seat, col: FourMove): Transition<FourState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  if (!Number.isInteger(col) || col < 0 || col >= COLS) throw new Error('bad column');
  const cell = dropCell(state.cells, col);
  if (cell < 0) throw new Error('column full');
  const cells = state.cells.slice();
  cells[cell] = seat;
  const line = lineThrough(cells, cell);
  const events: GameEvent[] = [{ kind: 'drop', seat, cell }];
  let result: GameStatus = { kind: 'playing' };
  if (line.length) {
    result = { kind: 'won', winners: [seat] };
    events.push({ kind: 'win', winners: [seat] });
  } else if (cells.every((c) => c !== null)) {
    result = { kind: 'draw' };
    events.push({ kind: 'draw' });
  }
  return { state: { cells, turn: (seat + 1) % 2, lastCell: cell, line, result }, events };
}

/** Time ran out: the player loses that turn (brief default). */
export function onTimeout(state: FourState, seat: Seat): Transition<FourState> {
  if (seat !== state.turn || state.result.kind !== 'playing') return { state, events: [] };
  return { state: { ...state, turn: (seat + 1) % 2 }, events: [] };
}

// ---------------------------------------------------------------------------
// Computer player.

/** Centre columns first: better moves are searched first, so pruning bites. */
const ORDER = [3, 2, 4, 1, 5, 0, 6];

function score(cells: readonly (Seat | null)[], me: Seat): number {
  let total = 0;
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      for (const [dr, dc] of DIRS) {
        const er = r + dr * 3;
        const ec = c + dc * 3;
        if (er < 0 || er >= ROWS || ec < 0 || ec >= COLS) continue;
        let mine = 0;
        let theirs = 0;
        for (let k = 0; k < 4; k++) {
          const v = cells[(r + dr * k) * COLS + c + dc * k];
          if (v === me) mine++;
          else if (v !== null) theirs++;
        }
        if (theirs === 0) total += mine === 3 ? 5 : mine === 2 ? 2 : 0;
        if (mine === 0) total -= theirs === 3 ? 6 : theirs === 2 ? 2 : 0;
      }
  for (let r = 0; r < ROWS; r++) {
    const v = cells[r * COLS + 3];
    if (v === me) total += 3;
    else if (v !== null) total -= 3;
  }
  return total;
}

function search(cells: (Seat | null)[], turn: Seat, me: Seat, depth: number, alpha: number, beta: number): number {
  const cols = ORDER.filter((c) => cells[c] === null);
  if (cols.length === 0) return 0;
  if (depth === 0) return score(cells, me);
  let best = turn === me ? -Infinity : Infinity;
  for (const col of cols) {
    const cell = dropCell(cells, col);
    cells[cell] = turn;
    const won = lineThrough(cells, cell).length > 0;
    const v = won ? (turn === me ? 10_000 + depth : -10_000 - depth) : search(cells, (turn + 1) % 2, me, depth - 1, alpha, beta);
    cells[cell] = null;
    if (turn === me) {
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
    } else {
      best = Math.min(best, v);
      beta = Math.min(beta, v);
    }
    if (beta <= alpha) break;
  }
  return best;
}

export function chooseMove(s: FourState, seat: Seat, level: AiLevel, rng: Rng): FourMove {
  const moves = legalMoves(s, seat);
  if (moves.length === 0) throw new Error('no legal moves');
  const cells = s.cells.slice();
  const wins = (col: number, who: Seat) => {
    const cell = dropCell(cells, col);
    cells[cell] = who;
    const w = lineThrough(cells, cell).length > 0;
    cells[cell] = null;
    return w;
  };
  // Both levels take a win and block an obvious loss.
  const win = moves.find((c) => wins(c, seat));
  if (win !== undefined) return win;
  const block = moves.find((c) => wins(c, (seat + 1) % 2));
  if (block !== undefined) return block;
  if (level === 'simple') return moves[randomInt(rng, moves.length)]!;
  let best = -Infinity;
  let picks: number[] = [];
  for (const col of ORDER.filter((c) => moves.includes(c))) {
    const cell = dropCell(cells, col);
    cells[cell] = seat;
    const v = search(cells, (seat + 1) % 2, seat, level === 'expert' ? 6 : 5, -Infinity, Infinity);
    cells[cell] = null;
    if (v > best) {
      best = v;
      picks = [col];
    } else if (v === best) picks.push(col);
  }
  return picks[randomInt(rng, picks.length)]!;
}

export const fourRules: GameRules<FourState, FourMove, Record<string, never>> = {
  id: 'four',
  minPlayers: 2,
  maxPlayers: 2,
  setup: () => createState(),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves: (s, seat) => legalMoves(s, seat),
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

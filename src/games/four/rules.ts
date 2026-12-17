/**
 * Four in a Row: 7 columns × 6 rows, two players. Drop a disc into a column;
 * it falls to the lowest empty cell. Four of your discs in a line (across,
 * down or diagonal) wins. A full board with no line is a draw. Seat 0 starts.
 *
 * Drop Out mode adds a twist: each player gets 2 drops per game to pull one
 * of their own discs out from the bottom row, collapsing that column down by
 * one and opening surprise chain-wins.
 *
 * Cells are 0–41 (row*7+col), row 0 at the top.
 * Moves: 0–6 drop into the top of column c; 10–16 (POP_OFFSET + c) pop the
 * bottom disc out of column c in Drop Out mode.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt } from '../../engine/rng';

export const COLS = 7;
export const ROWS = 6;
export const MAX_DROPS_OUT = 2;
export const POP_OFFSET = 10;

export type FourVariant = 'classic' | 'dropout';

export function fourVariant(value: string | undefined): FourVariant {
  return value === 'dropout' ? 'dropout' : 'classic';
}

export function isPopMove(move: FourMove): boolean {
  return move >= POP_OFFSET && move < POP_OFFSET + COLS;
}

export function moveCol(move: FourMove): number {
  return isPopMove(move) ? move - POP_OFFSET : move;
}

export function popMove(col: number): FourMove {
  return POP_OFFSET + col;
}

export interface FourState {
  variant: FourVariant;
  /** Seat number per cell, or null. */
  cells: (Seat | null)[];
  turn: Seat;
  lastCell: number | null;
  /** Column whose bottom disc was just popped in Drop Out mode. */
  lastPopCol: number | null;
  /** Remaining bottom-row drops per seat (0 in Classic, starts at 2 in Drop Out). */
  dropsLeft: [number, number];
  /** The four winning cells once someone has won. */
  line: number[];
  result: GameStatus;
}

/** 0–6 drops into a column; 10–16 pops the bottom disc out of column (move - 10). */
export type FourMove = number;

export function createState(variant: FourVariant = 'classic'): FourState {
  const drops = variant === 'dropout' ? MAX_DROPS_OUT : 0;
  return {
    variant,
    cells: Array(COLS * ROWS).fill(null),
    turn: 0,
    lastCell: null,
    lastPopCol: null,
    dropsLeft: [drops, drops],
    line: [],
    result: { kind: 'playing' },
  };
}

/** The cell a disc dropped in `col` lands on, or -1 if the column is full. */
export function dropCell(cells: readonly (Seat | null)[], col: number): number {
  for (let r = ROWS - 1; r >= 0; r--) if (cells[r * COLS + col] === null) return r * COLS + col;
  return -1;
}

/** True when `seat` can pop their own bottom disc from `col`. */
export function canPopCol(s: FourState, seat: Seat, col: number): boolean {
  if (s.variant !== 'dropout' || s.result.kind !== 'playing' || seat !== s.turn) return false;
  if ((s.dropsLeft[seat] ?? 0) <= 0) return false;
  if (!Number.isInteger(col) || col < 0 || col >= COLS) return false;
  return s.cells[(ROWS - 1) * COLS + col] === seat;
}

export function legalMoves(s: FourState, seat: Seat = s.turn): FourMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  const drops = Array.from({ length: COLS }, (_, c) => c).filter((c) => s.cells[c] === null);
  if (s.variant !== 'dropout' || (s.dropsLeft[seat] ?? 0) <= 0) return drops;
  const pops = Array.from({ length: COLS }, (_, c) => c)
    .filter((c) => s.cells[(ROWS - 1) * COLS + c] === seat)
    .map(popMove);
  return [...drops, ...pops];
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

/** After popping `col`, scan the shifted column for any 4-in-a-row. Acting player wins ties. */
function winAfterPop(cells: readonly (Seat | null)[], col: number, actor: Seat): { winner: Seat; line: number[] } | null {
  let oppWin: { winner: Seat; line: number[] } | null = null;
  for (let r = ROWS - 1; r >= 0; r--) {
    const cell = r * COLS + col;
    const who = cells[cell];
    if (who === null || who === undefined) break;
    const line = lineThrough(cells, cell);
    if (!line.length) continue;
    if (who === actor) return { winner: actor, line };
    if (!oppWin) oppWin = { winner: who, line };
  }
  return oppWin;
}

function applyPopToCells(cells: (Seat | null)[], col: number): void {
  for (let r = ROWS - 1; r > 0; r--) {
    cells[r * COLS + col] = cells[(r - 1) * COLS + col] ?? null;
  }
  cells[col] = null;
}

export function applyMove(state: FourState, seat: Seat, move: FourMove): Transition<FourState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');

  if (isPopMove(move)) {
    const col = moveCol(move);
    if (state.variant !== 'dropout') throw new Error('drop out not enabled');
    if ((state.dropsLeft[seat] ?? 0) <= 0) throw new Error('no drops left');
    if (state.cells[(ROWS - 1) * COLS + col] !== seat) throw new Error('bottom disc is not yours');
    const cells = state.cells.slice();
    applyPopToCells(cells, col);
    const dropsLeft: [number, number] = [state.dropsLeft[0], state.dropsLeft[1]];
    dropsLeft[seat] = Math.max(0, (dropsLeft[seat] ?? 0) - 1);
    const events: GameEvent[] = [{ kind: 'pop', seat, col }];
    const hit = winAfterPop(cells, col, seat);
    let result: GameStatus = { kind: 'playing' };
    let line: number[] = [];
    if (hit) {
      result = { kind: 'won', winners: [hit.winner] };
      line = hit.line;
      events.push({ kind: 'win', winners: [hit.winner] });
    }
    return {
      state: {
        variant: state.variant,
        cells,
        turn: (seat + 1) % 2,
        lastCell: null,
        lastPopCol: col,
        dropsLeft,
        line,
        result,
      },
      events,
    };
  }

  const col = move;
  if (!Number.isInteger(col) || col < 0 || col >= COLS) throw new Error('bad column');
  const cell = dropCell(state.cells, col);
  if (cell < 0) throw new Error('column full');
  const cells = state.cells.slice();
  cells[cell] = seat;
  const line = lineThrough(cells, cell);
  const events: GameEvent[] = [{ kind: 'drop', seat, cell }];
  let result: GameStatus = { kind: 'playing' };
  const nextTurn: Seat = (seat + 1) % 2;
  if (line.length) {
    result = { kind: 'won', winners: [seat] };
    events.push({ kind: 'win', winners: [seat] });
  } else if (cells.every((c) => c !== null)) {
    const nextCanPop =
      state.variant === 'dropout' &&
      (state.dropsLeft[nextTurn] ?? 0) > 0 &&
      Array.from({ length: COLS }, (_, c) => c).some((c) => cells[(ROWS - 1) * COLS + c] === nextTurn);
    if (!nextCanPop) {
      result = { kind: 'draw' };
      events.push({ kind: 'draw' });
    }
  }
  return {
    state: {
      variant: state.variant,
      cells,
      turn: nextTurn,
      lastCell: cell,
      lastPopCol: null,
      dropsLeft: [state.dropsLeft[0], state.dropsLeft[1]],
      line,
      result,
    },
    events,
  };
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

function search(
  cells: (Seat | null)[],
  turn: Seat,
  me: Seat,
  depth: number,
  alpha: number,
  beta: number,
  dropsLeft: [number, number],
  dropout: boolean,
): number {
  const dropCols = ORDER.filter((c) => cells[c] === null);
  const popCols =
    dropout && (dropsLeft[turn] ?? 0) > 0 ? ORDER.filter((c) => cells[(ROWS - 1) * COLS + c] === turn) : [];
  if (dropCols.length === 0 && popCols.length === 0) return 0;
  if (depth === 0) return score(cells, me);
  let best = turn === me ? -Infinity : Infinity;
  const nextTurn = (turn + 1) % 2;

  for (const col of dropCols) {
    const cell = dropCell(cells, col);
    cells[cell] = turn;
    const won = lineThrough(cells, cell).length > 0;
    const v = won
      ? turn === me
        ? 10_000 + depth
        : -10_000 - depth
      : search(cells, nextTurn, me, depth - 1, alpha, beta, dropsLeft, dropout);
    cells[cell] = null;
    if (turn === me) {
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
    } else {
      best = Math.min(best, v);
      beta = Math.min(beta, v);
    }
    if (beta <= alpha) return best;
  }

  for (const col of popCols) {
    const saved = Array.from({ length: ROWS }, (_, r) => cells[r * COLS + col] ?? null);
    applyPopToCells(cells, col);
    dropsLeft[turn] = (dropsLeft[turn] ?? 0) - 1;
    const hit = winAfterPop(cells, col, turn);
    const v = hit
      ? hit.winner === me
        ? 10_000 + depth
        : -10_000 - depth
      : search(cells, nextTurn, me, depth - 1, alpha, beta, dropsLeft, dropout);
    dropsLeft[turn] = (dropsLeft[turn] ?? 0) + 1;
    for (let r = 0; r < ROWS; r++) cells[r * COLS + col] = saved[r] ?? null;
    if (turn === me) {
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
    } else {
      best = Math.min(best, v);
      beta = Math.min(beta, v);
    }
    if (beta <= alpha) return best;
  }

  return best;
}

export function chooseMove(s: FourState, seat: Seat, level: AiLevel, rng: Rng): FourMove {
  const moves = legalMoves(s, seat);
  if (moves.length === 0) throw new Error('no legal moves');
  const opp: Seat = (seat + 1) % 2;
  const dropout = s.variant === 'dropout';

  const winsDrop = (col: number, who: Seat) => {
    const cells = s.cells.slice();
    const cell = dropCell(cells, col);
    if (cell < 0) return false;
    cells[cell] = who;
    return lineThrough(cells, cell).length > 0;
  };
  const winsPop = (col: number, who: Seat) => {
    const cells = s.cells.slice();
    applyPopToCells(cells, col);
    return winAfterPop(cells, col, who)?.winner === who;
  };

  // Take any immediate win (drop or pop).
  const winNow = moves.find((m) => (isPopMove(m) ? winsPop(moveCol(m), seat) : winsDrop(m, seat)));
  if (winNow !== undefined) return winNow;

  // Block an opponent's immediate drop win.
  const blockDrop = moves.find((m) => !isPopMove(m) && winsDrop(m, opp));
  if (blockDrop !== undefined) return blockDrop;

  if (level === 'simple') return moves[randomInt(rng, moves.length)]!;

  const orderedMoves: FourMove[] = [
    ...ORDER.filter((c) => moves.includes(c)),
    ...ORDER.map(popMove).filter((m) => moves.includes(m)),
  ];

  const depth = dropout ? (level === 'expert' ? 4 : 3) : level === 'expert' ? 6 : 5;
  let best = -Infinity;
  let picks: FourMove[] = [];
  for (const m of orderedMoves) {
    const cells = s.cells.slice();
    const dropsLeft: [number, number] = [s.dropsLeft[0], s.dropsLeft[1]];
    let v: number;
    if (isPopMove(m)) {
      const col = moveCol(m);
      applyPopToCells(cells, col);
      dropsLeft[seat] = (dropsLeft[seat] ?? 0) - 1;
      const hit = winAfterPop(cells, col, seat);
      v = hit
        ? hit.winner === seat
          ? 10_000 + depth
          : -10_000 - depth
        : search(cells, opp, seat, depth, -Infinity, Infinity, dropsLeft, dropout);
    } else {
      const cell = dropCell(cells, m);
      cells[cell] = seat;
      v = search(cells, opp, seat, depth, -Infinity, Infinity, dropsLeft, dropout);
    }
    if (v > best) {
      best = v;
      picks = [m];
    } else if (v === best) picks.push(m);
  }
  return picks[randomInt(rng, picks.length)]!;
}

export const fourRules: GameRules<FourState, FourMove, { variant?: FourVariant }> = {
  id: 'four',
  minPlayers: 2,
  maxPlayers: 2,
  setup: (_players, options) => createState(fourVariant(options?.variant)),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves: (s, seat) => legalMoves(s, seat),
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

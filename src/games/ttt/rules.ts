/**
 * Tic Tac Toe.
 *
 * Classic: 3×3, two players, three in a row wins.
 * Modern: 6×6, two to four players, four in a row wins (across, down or
 * slanted). Five on a 6×6 board would almost always be blocked; four keeps
 * real attacks and double threats.
 *
 * A full board with no line is a draw. Seat 0 starts; turns go around.
 * Cells are row*size+col.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt } from '../../engine/rng';

export type TttVariant = 'classic' | 'modern';

export interface TttOptions {
  variant?: TttVariant;
}

export interface TttState {
  variant: TttVariant;
  size: number;
  /** In a row needed to win. */
  need: number;
  players: number;
  cells: (Seat | null)[];
  turn: Seat;
  lastCell: number | null;
  line: number[];
  result: GameStatus;
}

export type TttMove = number;

export function createState(players: number, variant: TttVariant = 'classic'): TttState {
  // Classic is a two-player game; more players always get the Modern board.
  const v: TttVariant = players > 2 ? 'modern' : variant;
  const size = v === 'classic' ? 3 : 6;
  return { variant: v, size, need: v === 'classic' ? 3 : 4, players, cells: Array(size * size).fill(null), turn: 0, lastCell: null, line: [], result: { kind: 'playing' } };
}

/** Every line of `need` cells on the board. */
const linesCache = new Map<string, number[][]>();
export function lines(size: number, need: number): number[][] {
  const key = `${size}/${need}`;
  const hit = linesCache.get(key);
  if (hit) return hit;
  const out: number[][] = [];
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++)
      for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]] as const) {
        const er = r + dr * (need - 1);
        const ec = c + dc * (need - 1);
        if (er < 0 || er >= size || ec < 0 || ec >= size) continue;
        out.push(Array.from({ length: need }, (_, k) => (r + dr * k) * size + c + dc * k));
      }
  linesCache.set(key, out);
  return out;
}

function winLine(s: Pick<TttState, 'size' | 'need'>, cells: readonly (Seat | null)[], cell: number): number[] {
  const who = cells[cell];
  if (who === null || who === undefined) return [];
  return lines(s.size, s.need).find((l) => l.includes(cell) && l.every((i) => cells[i] === who)) ?? [];
}

export function legalMoves(s: TttState, seat: Seat = s.turn): TttMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  return s.cells.flatMap((c, i) => (c === null ? [i] : []));
}

export function applyMove(state: TttState, seat: Seat, cell: TttMove): Transition<TttState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  if (!Number.isInteger(cell) || cell < 0 || cell >= state.cells.length || state.cells[cell] !== null) throw new Error('That square is taken.');
  const cells = state.cells.slice();
  cells[cell] = seat;
  const line = winLine(state, cells, cell);
  const events: GameEvent[] = [{ kind: 'mark', seat, cell }];
  let result: GameStatus = { kind: 'playing' };
  if (line.length) {
    result = { kind: 'won', winners: [seat] };
    events.push({ kind: 'win', winners: [seat] });
  } else if (cells.every((c) => c !== null)) {
    result = { kind: 'draw' };
    events.push({ kind: 'draw' });
  }
  return { state: { ...state, cells, turn: (seat + 1) % state.players, lastCell: cell, line, result }, events };
}

/** Time ran out: the player loses that turn. */
export function onTimeout(state: TttState, seat: Seat): Transition<TttState> {
  if (seat !== state.turn || state.result.kind !== 'playing') return { state, events: [] };
  return { state: { ...state, turn: (seat + 1) % state.players }, events: [{ kind: 'timeout', seat }] };
}

// ---------------------------------------------------------------------------
// Computer player.

function wins(s: TttState, cell: number, who: Seat): boolean {
  const cells = s.cells.slice();
  cells[cell] = who;
  return winLine(s, cells, cell).length > 0;
}

/** Perfect play on the 3×3 board (two players). */
function minimax(s: TttState, cells: (Seat | null)[], turn: Seat, me: Seat, depth: number): number {
  let best = turn === me ? -Infinity : Infinity;
  let any = false;
  for (let i = 0; i < 9; i++) {
    if (cells[i] !== null) continue;
    any = true;
    cells[i] = turn;
    const v = winLine(s, cells, i).length ? (turn === me ? 10 - depth : depth - 10) : minimax(s, cells, (turn + 1) % 2, me, depth + 1);
    cells[i] = null;
    best = turn === me ? Math.max(best, v) : Math.min(best, v);
  }
  return any ? best : 0;
}

/** How good a cell is: lines it builds for `me` and lines it breaks for others. */
function cellValue(s: TttState, cell: number, me: Seat): number {
  let v = 0;
  for (const l of lines(s.size, s.need)) {
    if (!l.includes(cell)) continue;
    const owners = new Set(l.map((i) => s.cells[i]).filter((x) => x !== null));
    const mine = l.filter((i) => s.cells[i] === me).length;
    if (owners.size === 0) v += 1;
    else if (owners.size === 1 && owners.has(me)) v += 4 ** mine;
    else if (owners.size === 1) {
      const theirs = l.filter((i) => s.cells[i] !== null).length;
      v += 0.8 * 4 ** theirs;
    }
  }
  return v;
}

export function chooseMove(s: TttState, seat: Seat, level: AiLevel, rng: Rng): TttMove {
  const moves = legalMoves(s, seat);
  if (moves.length === 0) throw new Error('no legal moves');
  const pick = (xs: number[]) => xs[randomInt(rng, xs.length)]!;
  const win = moves.filter((c) => wins(s, c, seat));
  if (win.length) return pick(win);
  // Block whoever plays next first, then anyone else about to win.
  for (let k = 1; k < s.players; k++) {
    const block = moves.filter((c) => wins(s, c, (seat + k) % s.players));
    if (block.length) return pick(block);
  }
  if (level === 'simple') return pick(moves);
  if (s.variant === 'classic' && s.players === 2) {
    const cells = s.cells.slice();
    let best = -Infinity;
    let top: number[] = [];
    const safe: number[] = [];
    for (const c of moves) {
      cells[c] = seat;
      const v = minimax(s, cells, (seat + 1) % 2, seat, 1);
      cells[c] = null;
      if (v >= 0) safe.push(c);
      if (v > best) [best, top] = [v, [c]];
      else if (v === best) top.push(c);
    }
    return pick(level === 'challenging' && best === 0 && safe.length ? safe : top);
  }
  const scored = moves.map((c) => {
    const cells = s.cells.slice();
    cells[c] = seat;
    const threats = moves.filter((next) => next !== c && wins({ ...s, cells }, next, seat)).length;
    const enemy = (seat + 1) % s.players;
    const forks = s.variant === 'classic' ? moves.filter((next) => {
      if (next === c) return false;
      cells[next] = enemy;
      const threats = moves.filter((to) => to !== c && to !== next && wins({ ...s, cells }, to, enemy)).length;
      cells[next] = null;
      return threats > 1;
    }).length : 0;
    return { c, v: cellValue(s, c, seat) + threats * (level === 'expert' ? 14 : 9) - forks * 18 };
  });
  const best = Math.max(...scored.map((x) => x.v));
  return pick(scored.filter((x) => x.v >= best - 1e-9).map((x) => x.c));
}

export const tttRules: GameRules<TttState, TttMove, TttOptions> = {
  id: 'ttt',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, o) => createState(players, o?.variant ?? 'classic'),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves: (s, seat) => legalMoves(s, seat),
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

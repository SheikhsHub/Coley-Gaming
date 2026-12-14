/**
 * Ultimate Tic Tac Toe (brief §6.1).
 *
 * Two players: nine 3×3 boards in a 3×3 big board (cells 0–80; cell i is in
 * small board floor(i/9) at local position i%9). Your square's local position
 * sends the opponent to that small board; if it is decided, they play anywhere.
 * Three won boards in a row wins; otherwise most boards won.
 *
 * Three or four players: one 10×10 grid, four in a row wins.
 *
 * Hidden mines (fair-play system): one per small board, or two per 5×5
 * quadrant on the big grid. A mine fires once, on the mark placed on it, with
 * one random trap: flip that mark to the next player, skip the player's next
 * turn, or wipe the mark off.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { placeBalancedMines } from '../../engine/fairplay';
import { randomInt } from '../../engine/rng';

export type Mode = 'nine' | 'grid';
export type Trap = 'flip' | 'skip' | 'wipe';
export const TRAPS: readonly Trap[] = ['flip', 'skip', 'wipe'];

export interface UtttState {
  mode: Mode;
  players: number;
  /** Owner of each cell, or null. */
  cells: (Seat | null)[];
  /** Nine-board mode: winner of each small board, 'draw' when full, else null. */
  boards: (Seat | 'draw' | null)[];
  /** Nine-board mode: board the next player must use, or null for anywhere. */
  forced: number | null;
  turn: Seat;
  /** Seats that lose their next turn. */
  skipNext: boolean[];
  /** Hidden mine cells not yet triggered. UI must never display these before the end. */
  mines: number[];
  /** All mines placed at setup (the committed map). */
  mineMap: number[];
  lastMove: number | null;
  result: GameStatus;
}

export type UtttMove = number;

export const GRID = 10;
const NINE_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
] as const;

export function boardOf(cell: number): number {
  return Math.floor(cell / 9);
}
export function localOf(cell: number): number {
  return cell % 9;
}

/** Regions the mines are spread across. */
export function mineRegions(mode: Mode): number[][] {
  if (mode === 'nine') return Array.from({ length: 9 }, (_, b) => Array.from({ length: 9 }, (_, c) => b * 9 + c));
  const regions: number[][] = [[], [], [], []];
  for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) regions[(r < 5 ? 0 : 2) + (c < 5 ? 0 : 1)]!.push(r * GRID + c);
  return regions;
}
export const MINES_PER_REGION: Record<Mode, number> = { nine: 1, grid: 2 };

export function createState(players: number, mineMap: number[]): UtttState {
  const mode: Mode = players === 2 ? 'nine' : 'grid';
  return {
    mode,
    players,
    cells: Array(mode === 'nine' ? 81 : GRID * GRID).fill(null),
    boards: Array(9).fill(null),
    forced: null,
    turn: 0,
    skipNext: Array(players).fill(false),
    mines: [...mineMap],
    mineMap: [...mineMap],
    lastMove: null,
    result: { kind: 'playing' },
  };
}

function lineOwner(cells: readonly (Seat | null)[], line: readonly number[]): Seat | null {
  const first = cells[line[0]!];
  if (first === null || first === undefined) return null;
  return line.every((i) => cells[i] === first) ? first : null;
}

function smallBoardResult(cells: readonly (Seat | null)[], b: number): Seat | 'draw' | null {
  const local = cells.slice(b * 9, b * 9 + 9);
  for (const line of NINE_LINES) {
    const w = lineOwner(local, line);
    if (w !== null) return w;
  }
  return local.every((c) => c !== null) ? 'draw' : null;
}

/** Seat with four in a row through `cell` on the big grid, or null. */
function gridFourAt(cells: readonly (Seat | null)[], cell: number): Seat | null {
  const who = cells[cell];
  if (who === null || who === undefined) return null;
  const r0 = Math.floor(cell / GRID);
  const c0 = cell % GRID;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]] as const) {
    let run = 1;
    for (const sign of [1, -1]) {
      let r = r0 + dr * sign;
      let c = c0 + dc * sign;
      while (r >= 0 && r < GRID && c >= 0 && c < GRID && cells[r * GRID + c] === who) {
        run++;
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (run >= 4) return who;
  }
  return null;
}

/** Nine-board mode: the three boards in a row that decided the game, if any. */
export function winningLine(s: UtttState): number[] | null {
  if (s.mode !== 'nine') return null;
  for (const line of NINE_LINES) {
    const w = s.boards[line[0]];
    if (typeof w === 'number' && line.every((b) => s.boards[b] === w)) return [...line];
  }
  return null;
}

export function legalMoves(s: UtttState): number[] {
  if (s.result.kind !== 'playing') return [];
  const out: number[] = [];
  if (s.mode === 'grid') {
    s.cells.forEach((v, i) => v === null && out.push(i));
    return out;
  }
  for (let b = 0; b < 9; b++) {
    if (s.boards[b] !== null) continue;
    if (s.forced !== null && s.forced !== b) continue;
    for (let c = 0; c < 9; c++) if (s.cells[b * 9 + c] === null) out.push(b * 9 + c);
  }
  return out;
}

function nextSeat(s: UtttState, from: Seat): Seat {
  return (from + 1) % s.players;
}

/** Passes the turn on, consuming any "skip next turn" penalties. */
function advanceTurn(s: UtttState, events: GameEvent[]): void {
  let seat = nextSeat(s, s.turn);
  for (let guard = 0; guard < s.players && s.skipNext[seat]; guard++) {
    s.skipNext[seat] = false;
    events.push({ kind: 'skipped', seat });
    seat = nextSeat(s, seat);
  }
  s.turn = seat;
}

function settle(s: UtttState): void {
  if (s.mode === 'grid') {
    if (s.cells.every((c) => c !== null)) s.result = { kind: 'draw' };
    return;
  }
  for (const line of NINE_LINES) {
    const owners = line.map((b) => s.boards[b]);
    const w = owners[0];
    if (typeof w === 'number' && owners.every((o) => o === w)) {
      s.result = { kind: 'won', winners: [w] };
      return;
    }
  }
  if (s.boards.every((b) => b !== null)) {
    // Tiebreak: most small boards won.
    const counts = Array(s.players).fill(0) as number[];
    for (const b of s.boards) if (typeof b === 'number') counts[b]!++;
    const best = Math.max(...counts);
    const winners = counts.flatMap((n, seat) => (n === best ? [seat] : []));
    s.result = winners.length === 1 ? { kind: 'won', winners } : { kind: 'draw' };
  }
}

function setForced(s: UtttState, cell: number): void {
  if (s.mode !== 'nine') return;
  const target = localOf(cell);
  s.forced = s.boards[target] === null ? target : null;
}

function clone(s: UtttState): UtttState {
  return { ...s, cells: s.cells.slice(), boards: s.boards.slice(), skipNext: s.skipNext.slice(), mines: s.mines.slice() };
}

export function applyMove(state: UtttState, seat: Seat, cell: number, rng: Rng): Transition<UtttState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  if (!legalMoves(state).includes(cell)) throw new Error(`illegal move ${cell}`);
  const s = clone(state);
  const events: GameEvent[] = [{ kind: 'place', seat, cell }];
  s.cells[cell] = seat;
  s.lastMove = cell;

  const mineIdx = s.mines.indexOf(cell);
  if (mineIdx >= 0) {
    s.mines.splice(mineIdx, 1);
    const trap = TRAPS[randomInt(rng, TRAPS.length)]!;
    events.push({ kind: 'mine', seat, cell, trap });
    if (trap === 'flip') s.cells[cell] = nextSeat(s, seat);
    else if (trap === 'wipe') s.cells[cell] = null;
    else s.skipNext[seat] = true;
  }

  if (s.mode === 'nine') {
    const b = boardOf(cell);
    const res = smallBoardResult(s.cells, b);
    if (res !== null) {
      s.boards[b] = res;
      events.push({ kind: res === 'draw' ? 'board-full' : 'board-won', seat: res === 'draw' ? undefined : res, board: b });
    }
    settle(s);
  } else {
    const w = gridFourAt(s.cells, cell);
    if (w !== null) s.result = { kind: 'won', winners: [w] };
    else settle(s);
  }

  if (s.result.kind === 'playing') {
    setForced(s, cell);
    advanceTurn(s, events);
    // Nobody can move but the game is undecided (only possible after wipes in
    // corner cases): treat as decided by the tiebreak.
    if (legalMoves(s).length === 0) {
      s.forced = null;
      if (legalMoves(s).length === 0) s.result = { kind: 'draw' };
    }
  }
  if (s.result.kind === 'won') events.push({ kind: 'win', winners: s.result.winners });
  return { state: s, events };
}

export function onTimeout(state: UtttState, seat: Seat): Transition<UtttState> {
  if (seat !== state.turn) return { state, events: [] };
  const s = clone(state);
  const events: GameEvent[] = [];
  advanceTurn(s, events);
  return { state: s, events };
}

// ---------------------------------------------------------------------------
// Computer opponent. It never reads `mines`: it plays as blind as a person.

function wouldWinBoard(s: UtttState, cell: number, seat: Seat): boolean {
  const cells = s.cells.slice();
  cells[cell] = seat;
  return smallBoardResult(cells, boardOf(cell)) === seat;
}

function wouldWinGame(s: UtttState, cell: number, seat: Seat): boolean {
  if (s.mode === 'grid') {
    const cells = s.cells.slice();
    cells[cell] = seat;
    return gridFourAt(cells, cell) === seat;
  }
  if (!wouldWinBoard(s, cell, seat)) return false;
  const boards = s.boards.slice();
  boards[boardOf(cell)] = seat;
  return NINE_LINES.some((line) => line.every((b) => boards[b] === seat));
}

/** Can `seat` win small board `b` with one mark right now? */
function canWinBoardNow(s: UtttState, b: number, seat: Seat): boolean {
  if (s.boards[b] !== null) return false;
  for (let c = 0; c < 9; c++) if (s.cells[b * 9 + c] === null && wouldWinBoard(s, b * 9 + c, seat)) return true;
  return false;
}

function gridLineScore(s: UtttState, cell: number, seat: Seat): number {
  const r0 = Math.floor(cell / GRID);
  const c0 = cell % GRID;
  let score = 0;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]] as const) {
    let run = 0;
    for (const sign of [1, -1]) {
      let r = r0 + dr * sign;
      let c = c0 + dc * sign;
      while (r >= 0 && r < GRID && c >= 0 && c < GRID && s.cells[r * GRID + c] === seat) {
        run++;
        r += dr * sign;
        c += dc * sign;
      }
    }
    score += run * run;
  }
  return score;
}

function scoreMove(s: UtttState, cell: number, seat: Seat): number {
  if (wouldWinGame(s, cell, seat)) return 10_000;
  let score = 0;
  for (let o = 0; o < s.players; o++) {
    if (o !== seat && wouldWinGame(s, cell, o)) score += 5_000; // block a game win
  }
  if (s.mode === 'grid') {
    score += gridLineScore(s, cell, seat) * 10;
    for (let o = 0; o < s.players; o++) if (o !== seat) score += gridLineScore(s, cell, o) * 6;
    const r = Math.floor(cell / GRID);
    const c = cell % GRID;
    return score - (Math.abs(r - 4.5) + Math.abs(c - 4.5));
  }
  if (wouldWinBoard(s, cell, seat)) score += 300;
  for (let o = 0; o < s.players; o++) if (o !== seat && wouldWinBoard(s, cell, o)) score += 200;
  // Where does this send the opponent?
  const target = localOf(cell);
  const opp = nextSeat(s, seat);
  const after = s.boards.slice();
  if (wouldWinBoard(s, cell, seat)) after[boardOf(cell)] = seat;
  if (after[target] !== null) score -= 120; // gives a free choice
  else if (canWinBoardNow(s, target, opp)) score -= 250;
  const local = localOf(cell);
  score += local === 4 ? 15 : local % 2 === 0 ? 8 : 0;
  return score;
}

export function chooseMove(s: UtttState, seat: Seat, level: AiLevel, rng: Rng): number {
  const moves = legalMoves(s);
  if (moves.length === 0) throw new Error('no legal moves');
  if (level === 'simple') {
    // Takes a game-winning square if it sees one, otherwise plays at random.
    const win = moves.find((m) => wouldWinGame(s, m, seat));
    return win ?? moves[randomInt(rng, moves.length)]!;
  }
  const ranked = moves.map((move) => ({ move, score: scoreMove(s, move, seat) })).sort((a, b) => b.score - a.score);
  const top = ranked[0]!;
  if (level === 'challenging' || top.score >= 5_000) {
    const tied = ranked.filter((entry) => entry.score === top.score);
    return tied[randomInt(rng, tied.length)]!.move;
  }
  // Read the next reply for the most promising moves, using public board state.
  const candidates = ranked.slice(0, 10).map(({ move, score }) => {
    const after = applyMove({ ...s, mines: [] }, seat, move, rng).state;
    const replies = after.result.kind === 'playing' ? legalMoves(after) : [];
    const danger = Math.max(0, ...replies.map((reply) => scoreMove(after, reply, after.turn)));
    return { move, score: score - danger * 0.55 };
  });
  return candidates.reduce((best, next) => next.score > best.score ? next : best).move;
}

export const utttRules: GameRules<UtttState, UtttMove, Record<string, never>> = {
  id: 'ultimate-ttt',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, _options, rng) => {
    const mode: Mode = players === 2 ? 'nine' : 'grid';
    return createState(players, placeBalancedMines(mineRegions(mode), MINES_PER_REGION[mode], rng).cells);
  },
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves: (s, seat) => (seat === s.turn ? legalMoves(s) : []),
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

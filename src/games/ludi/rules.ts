/**
 * Ludi (Ludo), 2–4 players, four pieces each, one die.
 *
 * The track is 52 squares around a cross. Each colour starts on its own start
 * square, goes once around (51 squares), then up its own five-square home
 * column to home. Positions are counted from the player's start square:
 * -1 = in the yard, 0–50 = on the track, 51–55 = home column, 56 = home.
 *
 * Roll a 6 to bring a piece out onto your start square. A 6 rolls again;
 * three 6s in a row lose the turn. Landing on another player's piece sends
 * it back to their yard, unless it sits on a safe square (the four start
 * squares and the four stars). Home needs the exact roll. First to get all
 * four pieces home wins.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt } from '../../engine/rng';

export const TRACK = 52;
export const HOME = 56;
export const LAST_TRACK = 50;
/** Absolute squares where pieces cannot be captured: starts and stars. */
export const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

export interface LudiState {
  players: number;
  /** Which arm of the board (0 left, 1 top, 2 right, 3 bottom) each seat uses. */
  arms: number[];
  pieces: number[][];
  turn: Seat;
  phase: 'roll' | 'move';
  die: number | null;
  sixes: number;
  last: { seat: Seat; piece: number; from: number; to: number; captured: { seat: Seat; piece: number }[] } | null;
  result: GameStatus;
}

export type LudiMove = { kind: 'roll' } | { kind: 'move'; piece: number };

/** Two players sit opposite each other. */
export function armsFor(players: number): number[] {
  return players === 2 ? [0, 2] : Array.from({ length: players }, (_, i) => i);
}

export function createState(players: number): LudiState {
  if (players < 2 || players > 4) throw new Error('Ludi needs 2–4 players');
  return { players, arms: armsFor(players), pieces: Array.from({ length: players }, () => [-1, -1, -1, -1]), turn: 0, phase: 'roll', die: null, sixes: 0, last: null, result: { kind: 'playing' } };
}

/** The absolute track square of a piece, or null when it is off the shared track. */
export function square(arm: number, pos: number): number | null {
  return pos >= 0 && pos <= LAST_TRACK ? (arm * 13 + pos) % TRACK : null;
}

/** Where a piece would land with this roll, or null if it cannot move. */
export function target(pos: number, die: number): number | null {
  if (pos === -1) return die === 6 ? 0 : null;
  if (pos === HOME) return null;
  return pos + die <= HOME ? pos + die : null;
}

export function movable(s: LudiState, seat: Seat): number[] {
  if (s.phase !== 'move' || s.die === null || seat !== s.turn) return [];
  return s.pieces[seat]!.flatMap((p, i) => (target(p, s.die!) !== null ? [i] : []));
}

export function legalMoves(s: LudiState, seat: Seat): LudiMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  if (s.phase === 'roll') return [{ kind: 'roll' }];
  return movable(s, seat).map((piece) => ({ kind: 'move', piece }));
}

const next = (s: LudiState, seat: Seat) => (seat + 1) % s.players;

export function applyMove(state: LudiState, seat: Seat, move: LudiMove, rng: Rng): Transition<LudiState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  const events: GameEvent[] = [];
  if (move?.kind === 'roll') {
    if (state.phase !== 'roll') throw new Error('Move a piece first.');
    const die = 1 + randomInt(rng, 6);
    const sixes = die === 6 ? state.sixes + 1 : 0;
    events.push({ kind: 'roll', seat, die });
    if (sixes === 3) {
      events.push({ kind: 'threesixes', seat });
      return { state: { ...state, die, sixes: 0, phase: 'roll', turn: next(state, seat) }, events };
    }
    const s: LudiState = { ...state, die, sixes, phase: 'move' };
    if (movable(s, seat).length === 0) {
      events.push({ kind: 'nomove', seat });
      return { state: { ...s, phase: 'roll', sixes: die === 6 ? sixes : 0, turn: die === 6 ? seat : next(state, seat) }, events };
    }
    return { state: s, events };
  }
  if (move?.kind !== 'move') throw new Error('bad move');
  if (state.phase !== 'move' || state.die === null) throw new Error('Roll first.');
  const from = state.pieces[seat]![move.piece];
  const to = from === undefined ? null : target(from, state.die);
  if (from === undefined || to === null) throw new Error('That piece cannot move.');
  const pieces = state.pieces.map((p) => [...p]);
  pieces[seat]![move.piece] = to;
  const captured: { seat: Seat; piece: number }[] = [];
  const sq = square(state.arms[seat]!, to);
  if (sq !== null && !SAFE.has(sq))
    pieces.forEach((ps, other) => {
      if (other === seat) return;
      ps.forEach((p, i) => {
        if (square(state.arms[other]!, p) === sq) {
          ps[i] = -1;
          captured.push({ seat: other, piece: i });
        }
      });
    });
  events.push({ kind: from === -1 ? 'enter' : to === HOME ? 'home' : 'move', seat, piece: move.piece, from, to });
  if (captured.length) events.push({ kind: 'capture', seat, captured });
  const last = { seat, piece: move.piece, from, to, captured };
  if (pieces[seat]!.every((p) => p === HOME)) {
    events.push({ kind: 'win', winners: [seat] });
    return { state: { ...state, pieces, phase: 'roll', last, result: { kind: 'won', winners: [seat] } }, events };
  }
  const again = state.die === 6;
  return { state: { ...state, pieces, phase: 'roll', last, sixes: again ? state.sixes : 0, turn: again ? seat : next(state, seat) }, events };
}

/** Time ran out: the player loses the turn. */
export function onTimeout(state: LudiState, seat: Seat): Transition<LudiState> {
  if (seat !== state.turn || state.result.kind !== 'playing') return { state, events: [] };
  return { state: { ...state, phase: 'roll', sixes: 0, turn: next(state, seat) }, events: [{ kind: 'timeout', seat }] };
}

// ---------------------------------------------------------------------------
// Computer player.

/** Can another player's piece reach `sq` with one roll? */
function threatened(s: LudiState, seat: Seat, sq: number, pieces: number[][]): boolean {
  if (SAFE.has(sq)) return false;
  return pieces.some((ps, other) => {
    if (other === seat) return false;
    return ps.some((p) => {
      const at = square(s.arms[other]!, p);
      if (at === null) return false;
      const gap = (sq - at + TRACK) % TRACK;
      return gap >= 1 && gap <= 6 && p + gap <= LAST_TRACK;
    });
  });
}

export function chooseMove(s: LudiState, seat: Seat, level: AiLevel, rng: Rng): LudiMove {
  const moves = legalMoves(s, seat);
  if (moves.length === 0) throw new Error('no legal moves');
  if (moves[0]!.kind === 'roll' || level === 'simple') return moves[randomInt(rng, moves.length)]!;
  const arm = s.arms[seat]!;
  let best = -Infinity;
  let picks: LudiMove[] = [];
  for (const m of moves as { kind: 'move'; piece: number }[]) {
    const from = s.pieces[seat]![m.piece]!;
    const to = target(from, s.die!)!;
    const after = s.pieces.map((p) => [...p]);
    after[seat]![m.piece] = to;
    const sq = square(arm, to);
    let v = to - Math.max(from, 0);
    if (to === HOME) v += 60;
    if (from === -1) v += 35;
    if (sq !== null && !SAFE.has(sq) && s.pieces.some((ps, o) => o !== seat && ps.some((p) => square(s.arms[o]!, p) === sq))) v += 80;
    if (to > LAST_TRACK) v += 20;
    const fromSq = square(arm, from);
    if (fromSq !== null && threatened(s, seat, fromSq, s.pieces)) v += 25;
    if (sq !== null && threatened(s, seat, sq, after)) v -= 30;
    if (sq !== null && SAFE.has(sq)) v += 10;
    if (level === 'expert') {
      if (to === HOME) v += 20;
      if (sq !== null && threatened(s, seat, sq, after)) v -= 20;
      if (to > LAST_TRACK) v += 10;
    }
    if (v > best) [best, picks] = [v, [m]];
    else if (v === best) picks.push(m);
  }
  return picks[randomInt(rng, picks.length)]!;
}

export const ludiRules: GameRules<LudiState, LudiMove, Record<string, never>> = {
  id: 'ludi',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players) => createState(players),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves,
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

// ---------------------------------------------------------------------------
// Board layout on a 15×15 grid, for the screen.

/** The 52 track squares as [row, col], starting at arm 0's start square and going clockwise. */
export const TRACK_CELLS: [number, number][] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7],
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0],
  [6, 0],
];

/** Each arm's five home-column squares, outermost first. */
export const HOME_CELLS: [number, number][][] = [
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
];

/** Yard spots (four per arm) and each arm's 6×6 corner. */
export const YARD_CORNER: [number, number][] = [[0, 0], [0, 9], [9, 9], [9, 0]];
export const yardCells = (arm: number): [number, number][] => {
  const [r, c] = YARD_CORNER[arm]!;
  return [[r + 1, c + 1], [r + 1, c + 4], [r + 4, c + 1], [r + 4, c + 4]];
};
/** Where finished pieces gather, inside the centre. */
export const HOME_SPOT: [number, number][] = [[7, 6], [6, 7], [7, 8], [8, 7]];

/** Grid cell of a piece. */
export function cellOf(arm: number, pos: number, piece: number): [number, number] {
  if (pos === -1) return yardCells(arm)[piece]!;
  if (pos === HOME) return HOME_SPOT[arm]!;
  if (pos > LAST_TRACK) return HOME_CELLS[arm]![pos - LAST_TRACK - 1]!;
  return TRACK_CELLS[square(arm, pos)!]!;
}

export const HOP_MS = 180;
export const YARD_HOP_MS = 340;
export const CAPTURE_HOP_MS = 290;

export function ludiMovement(events: GameEvent[]) {
  return events.find((event): event is GameEvent & { seat: number; piece: number; from: number; to: number } =>
    (event.kind === 'enter' || event.kind === 'move' || event.kind === 'home') &&
    typeof event.seat === 'number' && typeof event.piece === 'number' &&
    typeof event.from === 'number' && typeof event.to === 'number');
}

export function ludiMoveTime(from: number, to: number): number {
  return from < 0 ? YARD_HOP_MS : (to - from) * HOP_MS;
}

export function ludiPause(events: GameEvent[]): number {
  const move = ludiMovement(events);
  if (!move) return 0;
  const capture = events.some((event) => event.kind === 'capture');
  return ludiMoveTime(move.from, move.to) + (capture ? CAPTURE_HOP_MS : 0) + 120;
}

export function ludiPath(arm: number, from: number, to: number, piece: number): [number, number][] {
  return Array.from({ length: to - from + 1 }, (_, step) => cellOf(arm, from + step, piece));
}

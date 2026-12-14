/**
 * Nine Men's Morris (brief §6.3), classic rules.
 *
 * 24 points on three nested squares joined at the side midpoints. Each player
 * has nine pieces. Phases (per player): placing, while pieces remain in hand;
 * moving, one step along a line to an empty point; flying, when down to three
 * pieces, to any empty point. Three in a row on a line (a mill) removes one
 * opponent piece; pieces in a mill are protected unless every opponent piece
 * is in a mill. You lose with fewer than three pieces or no legal move.
 * A draw is declared after 100 moves in a row with no piece removed.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt } from '../../engine/rng';

export const POINTS = 24;
export const PIECES = 9;
export const DRAW_PLIES = 100;

/** Drawing coordinates on a 7×7 grid. */
export const COORDS: [number, number][] = [
  [0, 0], [3, 0], [6, 0], [6, 3], [6, 6], [3, 6], [0, 6], [0, 3],
  [1, 1], [3, 1], [5, 1], [5, 3], [5, 5], [3, 5], [1, 5], [1, 3],
  [2, 2], [3, 2], [4, 2], [4, 3], [4, 4], [3, 4], [2, 4], [2, 3],
];

export const MILLS: number[][] = (() => {
  const m: number[][] = [];
  for (let ring = 0; ring < 3; ring++) {
    const o = ring * 8;
    for (let side = 0; side < 4; side++) m.push([o + side * 2, o + side * 2 + 1, o + ((side * 2 + 2) % 8)]);
  }
  for (const k of [1, 3, 5, 7]) m.push([k, k + 8, k + 16]);
  return m;
})();

export const ADJ: number[][] = (() => {
  const adj: number[][] = Array.from({ length: POINTS }, () => []);
  const link = (a: number, b: number) => {
    adj[a]!.push(b);
    adj[b]!.push(a);
  };
  for (let ring = 0; ring < 3; ring++) for (let k = 0; k < 8; k++) link(ring * 8 + k, ring * 8 + ((k + 1) % 8));
  for (const k of [1, 3, 5, 7]) {
    link(k, k + 8);
    link(k + 8, k + 16);
  }
  return adj;
})();

export interface MorrisState {
  points: (Seat | null)[];
  inHand: number[];
  turn: Seat;
  pliesSinceRemoval: number;
  lastMove: MorrisMove | null;
  result: GameStatus;
}

export interface MorrisMove {
  /** Null when placing from hand. */
  from: number | null;
  to: number;
  /** Opponent piece removed because this move made a mill. */
  remove: number | null;
}

export type Phase = 'placing' | 'moving' | 'flying';

export function createState(): MorrisState {
  return { points: Array(POINTS).fill(null), inHand: [PIECES, PIECES], turn: 0, pliesSinceRemoval: 0, lastMove: null, result: { kind: 'playing' } };
}

export function onBoard(s: MorrisState, seat: Seat): number {
  return s.points.reduce<number>((n, p) => n + (p === seat ? 1 : 0), 0);
}

export function phaseOf(s: MorrisState, seat: Seat): Phase {
  if (s.inHand[seat]! > 0) return 'placing';
  return onBoard(s, seat) === 3 ? 'flying' : 'moving';
}

export function inMill(points: readonly (Seat | null)[], p: number): boolean {
  const who = points[p];
  if (who === null || who === undefined) return false;
  return MILLS.some((m) => m.includes(p) && m.every((q) => points[q] === who));
}

/** Points the mover may remove after making a mill. */
export function removable(points: readonly (Seat | null)[], victim: Seat): number[] {
  const theirs = points.flatMap((v, i) => (v === victim ? [i] : []));
  const free = theirs.filter((p) => !inMill(points, p));
  return free.length ? free : theirs;
}

/** Piece moves before any removal: [from, to] pairs (from null = place). */
function baseMoves(s: MorrisState, seat: Seat): [number | null, number][] {
  const empty = s.points.flatMap((v, i) => (v === null ? [i] : []));
  const phase = phaseOf(s, seat);
  if (phase === 'placing') return empty.map((to) => [null, to]);
  const out: [number | null, number][] = [];
  s.points.forEach((v, from) => {
    if (v !== seat) return;
    const targets = phase === 'flying' ? empty : ADJ[from]!.filter((q) => s.points[q] === null);
    for (const to of targets) out.push([from, to]);
  });
  return out;
}

function makesMill(points: readonly (Seat | null)[], seat: Seat, from: number | null, to: number): boolean {
  const next = points.slice();
  if (from !== null) next[from] = null;
  next[to] = seat;
  return inMill(next, to);
}

export function legalMoves(s: MorrisState, seat: Seat = s.turn): MorrisMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  const out: MorrisMove[] = [];
  for (const [from, to] of baseMoves(s, seat)) {
    if (!makesMill(s.points, seat, from, to)) {
      out.push({ from, to, remove: null });
      continue;
    }
    const next = s.points.slice();
    if (from !== null) next[from] = null;
    next[to] = seat;
    const victims = removable(next, 1 - seat);
    // A mill with no opponent piece on the board to take still stands.
    if (victims.length === 0) out.push({ from, to, remove: null });
    for (const r of victims) out.push({ from, to, remove: r });
  }
  return out;
}

export function sameMove(a: MorrisMove, b: MorrisMove): boolean {
  return a.from === b.from && a.to === b.to && a.remove === b.remove;
}

function rawApply(state: MorrisState, seat: Seat, move: MorrisMove): MorrisState {
  const s: MorrisState = { ...state, points: state.points.slice(), inHand: state.inHand.slice() };
  if (move.from === null) s.inHand[seat]!--;
  else s.points[move.from] = null;
  s.points[move.to] = seat;
  if (move.remove !== null) s.points[move.remove] = null;
  s.pliesSinceRemoval = move.remove !== null ? 0 : s.pliesSinceRemoval + 1;
  s.lastMove = move;
  s.turn = 1 - seat;
  return s;
}

function settle(s: MorrisState, mover: Seat): void {
  const opp = 1 - mover;
  if (onBoard(s, opp) + s.inHand[opp]! < 3) s.result = { kind: 'won', winners: [mover] };
  else if (legalMoves(s, opp).length === 0) s.result = { kind: 'won', winners: [mover] };
  else if (s.pliesSinceRemoval >= DRAW_PLIES) s.result = { kind: 'draw' };
}

export function applyMove(state: MorrisState, seat: Seat, move: MorrisMove): Transition<MorrisState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  if (!legalMoves(state).some((m) => sameMove(m, move))) throw new Error('illegal move');
  const s = rawApply(state, seat, move);
  const events: GameEvent[] = [{ kind: move.from === null ? 'place' : 'move', seat, from: move.from, to: move.to }];
  if (move.remove !== null) events.push({ kind: 'mill', seat, at: move.to }, { kind: 'remove', seat, point: move.remove });
  settle(s, seat);
  if (s.result.kind === 'won') events.push({ kind: 'win', winners: s.result.winners });
  return { state: s, events };
}

export function onTimeout(state: MorrisState, seat: Seat): Transition<MorrisState> {
  if (seat !== state.turn || state.result.kind !== 'playing') return { state, events: [] };
  const s: MorrisState = { ...state, turn: 1 - seat, pliesSinceRemoval: state.pliesSinceRemoval + 1 };
  if (legalMoves(s).length === 0) s.result = { kind: 'won', winners: [seat] };
  return { state: s, events: [] };
}

// ---------------------------------------------------------------------------
// Coaching and computer opponent.

/** Moves that make a mill right now. */
export function millMoves(s: MorrisState, seat: Seat): MorrisMove[] {
  return legalMoves(s, seat).filter((m) => makesMill(s.points, seat, m.from, m.to));
}

/** Empty points where the opponent would complete a mill by placing (or moving) there next turn. */
export function threats(s: MorrisState, seat: Seat): number[] {
  const opp = 1 - seat;
  const probe: MorrisState = { ...s, turn: opp, result: { kind: 'playing' } };
  return [...new Set(millMoves(probe, opp).map((m) => m.to))];
}

function evaluate(s: MorrisState, me: Seat): number {
  if (s.result.kind === 'won') return s.result.winners[0] === me ? 100_000 : -100_000;
  let score = 0;
  for (const seat of [0, 1]) {
    const sign = seat === me ? 1 : -1;
    score += sign * (onBoard(s, seat) + s.inHand[seat]!) * 100;
    // Two in a row with the third point empty.
    for (const m of MILLS) {
      const mine = m.filter((p) => s.points[p] === seat).length;
      const empty = m.filter((p) => s.points[p] === null).length;
      if (mine === 2 && empty === 1) score += sign * 18;
      if (mine === 3) score += sign * 10;
    }
    if (phaseOf(s, seat) === 'moving') score += sign * Math.min(baseMoves(s, seat).length, 10) * 3;
  }
  return score;
}

function search(s: MorrisState, depth: number, alpha: number, beta: number, me: Seat): number {
  if (depth === 0 || s.result.kind !== 'playing') return evaluate(s, me);
  const moves = legalMoves(s);
  const maximizing = s.turn === me;
  let best = maximizing ? -Infinity : Infinity;
  for (const m of moves) {
    const next = rawApply(s, s.turn, m);
    settle(next, s.turn);
    const v = search(next, depth - 1, alpha, beta, me);
    if (maximizing) {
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

export function chooseMove(s: MorrisState, seat: Seat, level: AiLevel, rng: Rng): MorrisMove {
  const moves = legalMoves(s, seat);
  if (moves.length === 0) throw new Error('no legal moves');
  if (level === 'simple') {
    const mills = millMoves(s, seat);
    const pool = mills.length ? mills : moves;
    return pool[randomInt(rng, pool.length)]!;
  }
  let best = -Infinity;
  let picks: MorrisMove[] = [];
  const flying = phaseOf(s, seat) === 'flying' || phaseOf(s, 1 - seat) === 'flying';
  const depth = flying ? 2 : level === 'expert' ? 4 : 3;
  for (const m of moves) {
    const next = rawApply(s, seat, m);
    settle(next, seat);
    // A piece taken now beats an equal-looking promise of one later.
    const v = search(next, depth - 1, -Infinity, Infinity, seat) + (m.remove !== null ? 5 : 0);
    if (v > best) {
      best = v;
      picks = [m];
    } else if (v === best) picks.push(m);
  }
  return picks[randomInt(rng, picks.length)]!;
}

export interface CoachTip {
  text: string;
  /** Points worth looking at. */
  points: number[];
}

/** A plain-language hint for the player about to move (practice games). */
export function coachTip(s: MorrisState, seat: Seat): CoachTip {
  if (s.result.kind !== 'playing') return { text: '', points: [] };
  const phase = phaseOf(s, seat);
  const mills = millMoves(s, seat);
  if (mills.length) {
    const to = [...new Set(mills.map((m) => m.to))];
    return { text: 'You can make a mill right now! Use a glowing point, then take one of their pieces.', points: to };
  }
  const danger = threats(s, seat);
  if (danger.length) {
    if (phase === 'placing') return { text: 'Watch out: they have two in a row. Place a piece on the glowing point to block it.', points: danger };
    return { text: 'They are one move from a mill (glowing point). Block it if you can.', points: danger };
  }
  if (phase === 'placing')
    return { text: `Placing phase: ${s.inHand[seat]} pieces left in hand. Try to line up two in a row with the third point open.`, points: [] };
  if (phase === 'flying') return { text: 'You are down to three pieces, so you can fly: move any piece to any empty point.', points: [] };
  return { text: 'Moving phase: slide a piece along a line to the next empty point. Opening and closing a mill counts again!', points: [] };
}

export const morrisRules: GameRules<MorrisState, MorrisMove, Record<string, never>> = {
  id: 'morris',
  minPlayers: 2,
  maxPlayers: 2,
  setup: () => createState(),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves: (s, seat) => legalMoves(s, seat),
  applyMove: (s, seat, m) => applyMove(s, seat, m),
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

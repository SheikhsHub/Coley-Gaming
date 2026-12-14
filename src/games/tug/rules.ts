/**
 * Tug of War, 2 players.
 *
 * A knot sits in the middle of a rope. Both players see the same puzzle and
 * race to type the answer:
 * - Right: the knot moves one step toward you.
 * - Wrong: it moves one step toward your opponent, and you are locked out of that puzzle.
 * - "Skip" means you give up on that puzzle. Both skipped, locked out, or the
 *   clock ran out: next puzzle, knot unmoved.
 * Pull the knot across your line (5 steps) to win. After the puzzle limit,
 * whoever has the knot on their side wins; dead level goes to sudden death.
 */
import { ACCURACY } from '../../engine/computer';
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { closeEnough, norm } from '../answers';
import { TUG_PUZZLES, TUG_TYPES } from './puzzles';

export const LINE = 5;
import { TUG_LIMITS as LIMIT_OPTIONS, TUG_LEVELS as LEVELS, TUG_KINDS as KINDS, type TugLevel, type TugKinds } from '../options';
export { LIMIT_OPTIONS, LEVELS, KINDS, TugLevel, TugKinds };
const PICTURE_TYPES = ['photo', 'rebus'];

export interface Puzzle {
  t: string;
  lvl: number;
  a: string;
  alt: string[];
  show: string;
  img: string;
  cat: string;
}

export const PUZZLES: Puzzle[] = TUG_PUZZLES.map(([t, lvl, a, alt, show, img, cat]) => ({ t, lvl, a, alt, show, img: img ? `/pics/${img}.webp` : '', cat }));
export const typeTitle = (t: string) => TUG_TYPES.find(([id]) => id === t)?.[1] ?? t;

export interface TugOptions {
  limit?: number;
  level?: TugLevel;
  kinds?: TugKinds;
}

export interface TugResult {
  puzzle: number;
  winner: Seat | null;
  misses: { seat: Seat; guess: string }[];
}

export interface TugState {
  deck: number[];
  limit: number;
  idx: number;
  /** Knot position: negative toward seat 0, positive toward seat 1. */
  knot: number;
  out: Seat[];
  passed: Seat[];
  misses: { seat: Seat; guess: string }[];
  pulls: number[];
  last: TugResult | null;
  result: GameStatus;
}

export type TugMove = { kind: 'answer'; text: string; at?: string } | { kind: 'pass'; at?: string };

export const atOf = (s: Pick<TugState, 'idx'>) => String(s.idx);
export const puzzleOf = (s: Pick<TugState, 'deck' | 'idx'>): Puzzle => PUZZLES[s.deck[s.idx % s.deck.length]!]!;
const toward = (seat: Seat) => (seat === 0 ? -1 : 1);

/** Spelling, patterns and anagrams must be exact; names allow a small typo. */
export function isRight(p: Puzzle, text: string): boolean {
  const g = norm(text);
  if (!g) {
    const entered = text.trim();
    return entered.length > 0 && [p.a, ...p.alt].some((answer) => entered.replace(/\uFE0F/g, '') === answer.trim().replace(/\uFE0F/g, ''));
  }
  const targets = [p.a, ...p.alt].map(norm).filter(Boolean);
  const exact = p.t === 'spell' || p.t === 'pattern' || p.t === 'scramble';
  return targets.some((t) => (exact ? g === t || g.replace(/ /g, '') === t.replace(/ /g, '') : closeEnough(g, t)));
}

export function createState(players: number, options: TugOptions, rng: Rng): TugState {
  if (players !== 2) throw new Error('Tug of War is for 2 players');
  const limit = (LIMIT_OPTIONS as readonly number[]).includes(options.limit ?? 0) ? options.limit! : 15;
  const level: TugLevel = LEVELS.includes(options.level as TugLevel) ? options.level! : 'mixed';
  const kinds: TugKinds = KINDS.includes(options.kinds as TugKinds) ? options.kinds! : 'all';
  const fits = (p: Puzzle) =>
    (level === 'mixed' || p.lvl === Number(level)) && (kinds === 'all' || (kinds === 'pictures') === PICTURE_TYPES.includes(p.t));
  const ids = PUZZLES.map((_, i) => i).filter((i) => fits(PUZZLES[i]!));
  // Rotate puzzle types so photos (the biggest group) do not crowd out the rest.
  const byType = TUG_TYPES.map(([t]) => shuffle(ids.filter((i) => PUZZLES[i]!.t === t), rng)).filter((l) => l.length);
  const deck: number[] = [];
  for (let k = 0; deck.length < Math.min(ids.length, 400); k++) for (const list of shuffle(byType, rng)) if (list[k] !== undefined) deck.push(list[k]!);
  return { deck, limit, idx: 0, knot: 0, out: [], passed: [], misses: [], pulls: [0, 0], last: null, result: { kind: 'playing' } };
}

const waiting = (s: TugState) => [0, 1].filter((i) => !s.out.includes(i) && !s.passed.includes(i));

/** The puzzle is over. Check for a winner, then move on. */
function next(s: TugState, winner: Seat | null, events: GameEvent[]): TugState {
  const last: TugResult = { puzzle: s.deck[s.idx % s.deck.length]!, winner, misses: s.misses };
  events.push({ kind: 'solved', seat: winner ?? undefined, answer: puzzleOf(s).a });
  const done = (w: Seat): TugState => {
    events.push({ kind: 'win', winners: [w] });
    return { ...s, last, result: { kind: 'won', winners: [w] } };
  };
  if (s.knot <= -LINE) return done(0);
  if (s.knot >= LINE) return done(1);
  const idx = s.idx + 1;
  if (idx >= s.limit && s.knot !== 0) return done(s.knot < 0 ? 0 : 1);
  if (idx >= s.deck.length) {
    events.push({ kind: 'win', winners: [0, 1] });
    return { ...s, last, result: { kind: 'draw' } };
  }
  if (idx === s.limit) events.push({ kind: 'sudden' });
  return { ...s, last, idx, out: [], passed: [], misses: [] };
}

export function canMove(s: TugState, seat: Seat): boolean {
  return s.result.kind === 'playing' && waiting(s).includes(seat);
}

export function legalMoves(s: TugState, seat: Seat): TugMove[] {
  return canMove(s, seat) ? [{ kind: 'pass', at: atOf(s) }, { kind: 'answer', text: puzzleOf(s).a, at: atOf(s) }] : [];
}

export function applyMove(state: TugState, seat: Seat, move: TugMove): Transition<TugState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error('You are out of this puzzle.');
  if (move?.at !== undefined && move.at !== atOf(state)) throw new Error('Too late: that one has moved on.');
  const events: GameEvent[] = [];
  if (move?.kind === 'pass') {
    const s = { ...state, passed: [...state.passed, seat] };
    events.push({ kind: 'pass', seat });
    return { state: waiting(s).length === 0 ? next(s, null, events) : s, events };
  }
  if (move?.kind !== 'answer' || typeof move.text !== 'string' || !move.text.trim()) throw new Error('Type an answer.');
  const text = move.text.trim().slice(0, 60);
  if (isRight(puzzleOf(state), text)) {
    events.push({ kind: 'pull', seat });
    const s = { ...state, knot: state.knot + toward(seat), pulls: state.pulls.map((n, i) => (i === seat ? n + 1 : n)) };
    return { state: next(s, seat, events), events };
  }
  const other = 1 - seat;
  events.push({ kind: 'miss', seat, guess: text });
  const s: TugState = { ...state, knot: state.knot + toward(other), out: [...state.out, seat], misses: [...state.misses, { seat, guess: text }] };
  if (s.knot <= -LINE || s.knot >= LINE || waiting(s).length === 0) return { state: next(s, null, events), events };
  return { state: s, events };
}

export function onTimeout(state: TugState): Transition<TugState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: next(state, null, events), events };
}

export function chooseMove(s: TugState, _seat: Seat, level: AiLevel, rng: Rng): TugMove {
  const odds = ACCURACY[level];
  const r = rng();
  if (r < odds) return { kind: 'answer', text: puzzleOf(s).a, at: atOf(s) };
  if (r < odds + 0.1) return { kind: 'answer', text: 'not sure', at: atOf(s) };
  return { kind: 'pass', at: atOf(s) };
}

export const tugRules: GameRules<TugState, TugMove, TugOptions> = {
  id: 'tug',
  minPlayers: 2,
  maxPlayers: 2,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? (waiting(s)[0] ?? null) : null),
  canMove,
  turnKey: atOf,
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

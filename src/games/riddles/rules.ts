/**
 * Riddle Me This, 2–4 players.
 *
 * A riddle appears one line at a time. Anyone may type an answer at any point:
 * - Right on line 1: double points. Line 2: one and a half. Line 3: the base 200, 400 or 600.
 * - Wrong: lose half the base and sit out the rest of that riddle.
 * - "Next line" means you want another clue. When everyone still in has asked
 *   for it (or the clock runs out), the next line shows. After line 3 nobody scores.
 * The last riddle of the match, the Sphinx riddle, is worth double. A tie at
 * the end goes to sudden-death riddles for the tied leaders.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { RIDDLES, type Riddle } from './riddles';

export const RIDDLE_COUNTS = [8, 12] as const;
export const LEVELS = ['climb', '200', '400', '600'] as const;
export type RiddleLevel = (typeof LEVELS)[number];
export const LINE_MULT = [2, 1.5, 1] as const;

export interface RiddleOptions {
  riddles?: number;
  level?: RiddleLevel;
}

export interface Miss {
  seat: Seat;
  guess: string;
}

export interface RiddleResult {
  riddle: number;
  winner: Seat | null;
  gain: number;
  line: number;
  misses: Miss[];
  penalty: number;
  sudden: boolean;
  sphinx: boolean;
}

export interface RiddleState {
  players: number;
  deck: number[];
  total: number;
  idx: number;
  /** Lines shown so far, minus one (0–2). */
  line: number;
  inPlay: Seat[];
  /** Seats that guessed wrong on this riddle. */
  out: Seat[];
  /** Seats that asked for the next line on this line. */
  passed: Seat[];
  misses: Miss[];
  scores: number[];
  last: RiddleResult | null;
  result: GameStatus;
}

/** `at` names the riddle and line the move was made on, so a late tap never lands on the next one. */
export type RiddleMove = { kind: 'answer'; text: string; at?: string } | { kind: 'pass'; at?: string };

export const atOf = (s: Pick<RiddleState, 'idx' | 'line'>) => `${s.idx}:${s.line}`;

export const riddleOf = (s: Pick<RiddleState, 'deck' | 'idx'>): Riddle => RIDDLES[s.deck[s.idx]!]!;
export const isSudden = (s: Pick<RiddleState, 'idx' | 'total'>) => s.idx >= s.total;
export const isSphinx = (s: Pick<RiddleState, 'idx' | 'total'>) => s.idx === s.total - 1;
/** The riddle's base value, doubled for the Sphinx riddle. */
export const baseOf = (s: RiddleState) => riddleOf(s).v * (isSphinx(s) ? 2 : 1);

/** Lowercase letters and digits only, without a leading "a", "an", "the" or "your". */
export function norm(text: string): string {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(a|an|the|your|its|it is|its a|its an|is it|i am|im)\s+/, '')
    .replace(/^(a|an|the)\s+/, '');
}

/** Typos: insertions, deletions, swaps of one letter, and two letters typed the wrong way round. */
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

/** Answers we accept: the answer (and its short form before ":" or ";"), plus the alternates. */
export function accepted(r: Riddle): string[] {
  const short = r.a.split(/[:;(]/)[0]!;
  return [...new Set([r.a, short, ...r.alt].map(norm).filter(Boolean))];
}

/** Forgiving check: exact, a small typo on longer answers, or a key phrase inside the guess. */
export function isRight(r: Riddle, text: string): boolean {
  const g = norm(text);
  if (!g) return false;
  return accepted(r).some((a) => {
    if (g === a || g.replace(/ /g, '') === a.replace(/ /g, '')) return true;
    if (a.length >= 5 && editDistance(g, a) <= (a.length >= 9 ? 2 : 1)) return true;
    // A key phrase inside a short sentence ("he had hiccups"), but not a long list of guesses.
    return a.length >= 4 && g.split(' ').length <= a.split(' ').length + 4 && ` ${g} `.includes(` ${a} `);
  });
}

function buildDeck(total: number, level: RiddleLevel, rng: Rng): number[] {
  const ids = RIDDLES.map((_, i) => i);
  const pick = (v: number) => shuffle(ids.filter((i) => RIDDLES[i]!.v === v), rng);
  let match: number[];
  if (level === 'climb') {
    const third = Math.round(total / 3);
    match = [...pick(200).slice(0, third), ...pick(400).slice(0, total - 2 * third), ...pick(600).slice(0, third)];
  } else {
    match = pick(Number(level)).slice(0, total);
  }
  const spare = shuffle(ids.filter((i) => !match.includes(i)), rng);
  return [...match, ...spare];
}

export function createState(players: number, options: RiddleOptions, rng: Rng): RiddleState {
  if (players < 2 || players > 4) throw new Error('Riddle Me This needs 2–4 players');
  const total = RIDDLE_COUNTS.includes(options.riddles as (typeof RIDDLE_COUNTS)[number]) ? options.riddles! : 8;
  const level: RiddleLevel = LEVELS.includes(options.level as RiddleLevel) ? options.level! : 'climb';
  const seats = Array.from({ length: players }, (_, i) => i);
  return { players, deck: buildDeck(total, level, rng), total, idx: 0, line: 0, inPlay: seats, out: [], passed: [], misses: [], scores: seats.map(() => 0), last: null, result: { kind: 'playing' } };
}

/** Seats still to act on this line. */
const waiting = (s: RiddleState) => s.inPlay.filter((i) => !s.out.includes(i) && !s.passed.includes(i));

function leaders(scores: number[], among: Seat[]): Seat[] {
  const best = Math.max(...among.map((i) => scores[i]!));
  return among.filter((i) => scores[i] === best);
}

/** The riddle is over: solved by `winner`, or nobody got it. Move on, or end the match. */
function finish(s: RiddleState, winner: Seat | null, gain: number, events: GameEvent[]): RiddleState {
  const r = riddleOf(s);
  const scores = s.scores.map((n, i) => (i === winner ? n + gain : n));
  const last: RiddleResult = { riddle: s.deck[s.idx]!, winner, gain, line: s.line, misses: s.misses, penalty: baseOf(s) / 2, sudden: isSudden(s), sphinx: isSphinx(s) };
  events.push({ kind: 'solved', seat: winner ?? undefined, answer: r.a });
  const idx = s.idx + 1;
  const base: RiddleState = { ...s, scores, last, idx, line: 0, out: [], passed: [], misses: [] };
  if (idx >= s.total) {
    const pool = idx > s.total ? s.inPlay : s.inPlay.map((_, i) => i);
    const top = leaders(scores, pool);
    if (top.length === 1 || idx >= s.deck.length) {
      events.push({ kind: 'win', winners: top });
      return { ...base, idx: s.idx, result: { kind: 'won', winners: top } };
    }
    if (idx === s.total) events.push({ kind: 'sudden', seats: top });
    return { ...base, inPlay: top };
  }
  return base;
}

/** Everyone has acted on this line: show the next one, or end the riddle after line 3. */
function advance(s: RiddleState, events: GameEvent[]): RiddleState {
  const anyoneLeft = s.inPlay.some((i) => !s.out.includes(i));
  if (s.line >= 2 || !anyoneLeft) return finish(s, null, 0, events);
  events.push({ kind: 'line', line: s.line + 1 });
  return { ...s, line: s.line + 1, passed: [] };
}

export function canMove(s: RiddleState, seat: Seat): boolean {
  return s.result.kind === 'playing' && waiting(s).includes(seat);
}

export function legalMoves(s: RiddleState, seat: Seat): RiddleMove[] {
  return canMove(s, seat) ? [{ kind: 'pass', at: atOf(s) }, { kind: 'answer', text: riddleOf(s).a, at: atOf(s) }] : [];
}

export function applyMove(state: RiddleState, seat: Seat, move: RiddleMove): Transition<RiddleState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error(state.out.includes(seat) ? 'You are out for this riddle.' : 'Wait for the next line.');
  if (move?.at !== undefined && move.at !== atOf(state)) {
    // A pass is only about the line it was made on; an answer is about the riddle.
    if (move.kind === 'pass' || move.at.split(':')[0] !== String(state.idx)) throw new Error('Too late: that one has moved on.');
  }
  const events: GameEvent[] = [];
  if (move?.kind === 'pass') {
    const s = { ...state, passed: [...state.passed, seat] };
    events.push({ kind: 'pass', seat });
    return { state: waiting(s).length === 0 ? advance(s, events) : s, events };
  }
  if (move?.kind !== 'answer' || typeof move.text !== 'string' || !move.text.trim()) throw new Error('Type an answer.');
  const text = move.text.trim().slice(0, 80);
  const base = baseOf(state);
  if (isRight(riddleOf(state), text)) {
    return { state: finish(state, seat, base * LINE_MULT[state.line]!, events), events };
  }
  const s: RiddleState = { ...state, scores: state.scores.map((n, i) => (i === seat ? n - base / 2 : n)), out: [...state.out, seat], misses: [...state.misses, { seat, guess: text }] };
  events.push({ kind: 'miss', seat, guess: text });
  return { state: waiting(s).length === 0 ? advance(s, events) : s, events };
}

/** Time is up on this line: the next line shows (or the riddle ends after line 3). */
export function onTimeout(state: RiddleState): Transition<RiddleState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: advance(state, events), events };
}

/** The computer works it out sometimes, more often as more lines show. */
export function chooseMove(s: RiddleState, _seat: Seat, level: AiLevel, rng: Rng): RiddleMove {
  const odds = level === 'simple' ? [0.08, 0.2, 0.35] : [0.2, 0.4, 0.6];
  return rng() < odds[s.line]! ? { kind: 'answer', text: riddleOf(s).a, at: atOf(s) } : { kind: 'pass', at: atOf(s) };
}

export const riddleRules: GameRules<RiddleState, RiddleMove, RiddleOptions> = {
  id: 'riddles',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? (waiting(s)[0] ?? null) : null),
  canMove,
  // One clock per line of each riddle.
  turnKey: atOf,
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

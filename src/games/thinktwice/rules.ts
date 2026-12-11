/**
 * Think Twice, 2–4 players.
 *
 * One observation or trick puzzle at a time, usually a picture. Everyone may type
 * one answer while the clock runs:
 * - First right answer scores the puzzle's value (100, 200 or 300).
 * - Wrong: lose half the value and sit out the rest of that puzzle.
 * - "Pass" gives up on the puzzle. When everyone still in has passed or missed,
 *   or the clock runs out, the answer is shown and nobody scores.
 * Puzzles get harder through the match; the last one is worth double. A tie at
 * the end goes to sudden-death puzzles for the tied leaders.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { bank, type Puzzle } from './bank.js';
import { editDistance, norm } from '../answers';

export const PUZZLES = bank;
export const PUZZLE_COUNTS = [8, 12] as const;
export const VALUE = [0, 100, 200, 300] as const;

/** Answers nobody can type (they are an arrow symbol or a long description). */
const SKIP = new Set(['TT-8-01', 'TT-8-05']);

export interface ThinkOptions {
  puzzles?: number;
}

export interface Miss {
  seat: Seat;
  guess: string;
}

export interface ThinkResult {
  puzzle: number;
  winner: Seat | null;
  gain: number;
  misses: Miss[];
  penalty: number;
  sudden: boolean;
  last: boolean;
}

export interface ThinkState {
  players: number;
  deck: number[];
  total: number;
  idx: number;
  inPlay: Seat[];
  out: Seat[];
  passed: Seat[];
  misses: Miss[];
  scores: number[];
  last: ThinkResult | null;
  result: GameStatus;
}

/** `at` names the puzzle the move was made on, so a late tap never lands on the next one. */
export type ThinkMove = { kind: 'answer'; text: string; at?: number } | { kind: 'pass'; at?: number };

export const puzzleOf = (s: Pick<ThinkState, 'deck' | 'idx'>): Puzzle => PUZZLES[s.deck[s.idx]!]!;
export const isSudden = (s: Pick<ThinkState, 'idx' | 'total'>) => s.idx >= s.total;
export const isLast = (s: Pick<ThinkState, 'idx' | 'total'>) => s.idx === s.total - 1;
export const valueOf = (s: ThinkState) => VALUE[puzzleOf(s).difficulty] * (isLast(s) ? 2 : 1);

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
/** norm, with number words turned into digits ("three" → "3"). */
const clean = (t: string) =>
  norm(t)
    .split(' ')
    .map((w) => (NUMBERS.includes(w) ? String(NUMBERS.indexOf(w)) : w))
    .join(' ');

export function accepted(p: Puzzle): string[] {
  return [...new Set([p.answer, ...p.aliases].map(clean).filter(Boolean))];
}

/** Forgiving check: exact, a small typo on longer answers, a bare number for "75 cents", or a key phrase. */
export function isRight(p: Puzzle, text: string): boolean {
  const g = clean(text);
  if (!g || / or /.test(` ${g} `)) return false;
  return accepted(p).some((a) => {
    if (g === a || g.replace(/ /g, '') === a.replace(/ /g, '')) return true;
    if (/^\d+$/.test(g) && a.split(' ')[0] === g && !/\d/.test(a.split(' ').slice(1).join(' '))) return true;
    if (a.length >= 5 && !/\d/.test(a) && editDistance(g, a) <= (a.length >= 9 ? 2 : 1)) return true;
    return a.length >= 4 && g.split(' ').length <= a.split(' ').length + 4 && ` ${g} `.includes(` ${a} `);
  });
}

/** Main puzzles easiest first; then sudden-death puzzles. */
function buildDeck(total: number, rng: Rng): number[] {
  const seen = new Set<string>();
  const main = shuffle(
    PUZZLES.map((_, i) => i).filter((i) => !PUZZLES[i]!.sudden && !SKIP.has(PUZZLES[i]!.id)),
    rng,
  ).filter((i) => {
    // Most question types come in sets of five near-twins: keep one of each. Rebus,
    // literal-reading and common-sense puzzles share a type but are all different.
    const q = PUZZLES[i]!;
    const key = [2, 4, 6].includes(q.cat) ? q.id : `${q.cat} ${q.mechanic.replace(/\s*\d+$/, '')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const easy = main.filter((i) => PUZZLES[i]!.difficulty === 1);
  const mid = main.filter((i) => PUZZLES[i]!.difficulty === 2);
  const hard = main.filter((i) => PUZZLES[i]!.difficulty === 3);
  const third = Math.round(total / 3);
  const match = [...easy.slice(0, third), ...mid.slice(0, total - 2 * third), ...hard.slice(0, third)];
  const sudden = shuffle(
    PUZZLES.map((_, i) => i).filter((i) => PUZZLES[i]!.sudden),
    rng,
  );
  return [...match, ...sudden];
}

export function createState(players: number, options: ThinkOptions, rng: Rng): ThinkState {
  if (players < 2 || players > 4) throw new Error('Think Twice needs 2–4 players');
  const total = PUZZLE_COUNTS.includes(options.puzzles as (typeof PUZZLE_COUNTS)[number]) ? options.puzzles! : 8;
  const seats = Array.from({ length: players }, (_, i) => i);
  return { players, deck: buildDeck(total, rng), total, idx: 0, inPlay: seats, out: [], passed: [], misses: [], scores: seats.map(() => 0), last: null, result: { kind: 'playing' } };
}

const waiting = (s: ThinkState) => s.inPlay.filter((i) => !s.out.includes(i) && !s.passed.includes(i));

function leaders(scores: number[], among: Seat[]): Seat[] {
  const best = Math.max(...among.map((i) => scores[i]!));
  return among.filter((i) => scores[i] === best);
}

function finish(s: ThinkState, winner: Seat | null, gain: number, events: GameEvent[]): ThinkState {
  const p = puzzleOf(s);
  const scores = s.scores.map((n, i) => (i === winner ? n + gain : n));
  const last: ThinkResult = { puzzle: s.deck[s.idx]!, winner, gain, misses: s.misses, penalty: valueOf(s) / 2, sudden: isSudden(s), last: isLast(s) };
  events.push({ kind: 'solved', seat: winner ?? undefined, answer: p.answer });
  const idx = s.idx + 1;
  const base: ThinkState = { ...s, scores, last, idx, out: [], passed: [], misses: [] };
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

export function canMove(s: ThinkState, seat: Seat): boolean {
  return s.result.kind === 'playing' && waiting(s).includes(seat);
}

export function legalMoves(s: ThinkState, seat: Seat): ThinkMove[] {
  return canMove(s, seat) ? [{ kind: 'pass', at: s.idx }, { kind: 'answer', text: puzzleOf(s).answer, at: s.idx }] : [];
}

export function applyMove(state: ThinkState, seat: Seat, move: ThinkMove): Transition<ThinkState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error(state.out.includes(seat) ? 'You are out for this puzzle.' : 'Wait for the next puzzle.');
  if (move?.at !== undefined && move.at !== state.idx) throw new Error('Too late: that one has moved on.');
  const events: GameEvent[] = [];
  if (move?.kind === 'pass') {
    const s = { ...state, passed: [...state.passed, seat] };
    events.push({ kind: 'pass', seat });
    return { state: waiting(s).length === 0 ? finish(s, null, 0, events) : s, events };
  }
  if (move?.kind !== 'answer' || typeof move.text !== 'string' || !move.text.trim()) throw new Error('Type an answer.');
  const text = move.text.trim().slice(0, 80);
  const value = valueOf(state);
  if (isRight(puzzleOf(state), text)) return { state: finish(state, seat, value, events), events };
  const s: ThinkState = { ...state, scores: state.scores.map((n, i) => (i === seat ? n - value / 2 : n)), out: [...state.out, seat], misses: [...state.misses, { seat, guess: text }] };
  events.push({ kind: 'miss', seat, guess: text });
  return { state: waiting(s).length === 0 ? finish(s, null, 0, events) : s, events };
}

/** Time is up: show the answer, nobody scores. */
export function onTimeout(state: ThinkState): Transition<ThinkState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: finish(state, null, 0, events), events };
}

/** The computer spots it sometimes, less often on harder puzzles. */
export function chooseMove(s: ThinkState, _seat: Seat, level: AiLevel, rng: Rng): ThinkMove {
  const d = puzzleOf(s).difficulty;
  const odds = (level === 'simple' ? 0.35 : 0.6) - (d - 1) * 0.12;
  return rng() < odds ? { kind: 'answer', text: puzzleOf(s).answer, at: s.idx } : { kind: 'pass', at: s.idx };
}

export const thinkRules: GameRules<ThinkState, ThinkMove, ThinkOptions> = {
  id: 'thinktwice',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? (waiting(s)[0] ?? null) : null),
  canMove,
  turnKey: (s) => String(s.idx),
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

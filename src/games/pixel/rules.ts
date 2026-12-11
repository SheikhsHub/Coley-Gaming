/**
 * Pixel Rewind, 2–4 players.
 *
 * A picture starts as big blocks and sharpens in five steps. Anyone may type
 * what it is at any point:
 * - Right: 500 on the blurriest step, then 400, 300, 200, 100 on the sharpest.
 * - Wrong: you sit out the rest of that picture.
 * - "Sharper" means you want the next step. When everyone still in has asked
 *   (or the clock runs out) the picture sharpens. After the last step nobody scores.
 * Highest score after the last picture wins; a tie is shared.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { closeEnough, norm } from '../answers';
import { PIXEL_CARDS, PIXEL_CATS } from './pictures';

export const PICTURE_COUNTS = [8, 12] as const;
export const STEPS = 5;
/** Blocks across the picture at each step; the last step is the full picture. */
export const BLOCKS = [6, 10, 16, 28, 0] as const;
export const pointsAt = (step: number) => (STEPS - step) * 100;
export type PixelCat = 'mixed' | (typeof PIXEL_CATS)[number][0];
export const CAT_CHOICES: PixelCat[] = ['mixed', ...PIXEL_CATS.map(([id]) => id)];

export interface PixelCard {
  cat: string;
  a: string;
  alt: string[];
  hint: string;
  img: string;
}

export const CARDS: PixelCard[] = PIXEL_CARDS.map(([cat, a, alt, hint, img]) => ({ cat, a, alt, hint, img: `/pics/${img}.webp` }));

export interface PixelOptions {
  pictures?: number;
  cat?: PixelCat;
}

export interface Miss {
  seat: Seat;
  guess: string;
}

export interface PixelResult {
  card: number;
  winner: Seat | null;
  gain: number;
  step: number;
  misses: Miss[];
}

export interface PixelState {
  players: number;
  deck: number[];
  total: number;
  idx: number;
  step: number;
  out: Seat[];
  passed: Seat[];
  misses: Miss[];
  scores: number[];
  last: PixelResult | null;
  result: GameStatus;
}

export type PixelMove = { kind: 'answer'; text: string; at?: string } | { kind: 'pass'; at?: string };

export const atOf = (s: Pick<PixelState, 'idx' | 'step'>) => `${s.idx}:${s.step}`;
export const cardOf = (s: Pick<PixelState, 'deck' | 'idx'>): PixelCard => CARDS[s.deck[s.idx]!]!;

/** Exact, a small typo, or the answer without its first word ("Mr. Krabs" → "Krabs") when that is long enough. */
export function isRight(card: PixelCard, text: string): boolean {
  const g = norm(text);
  if (!g) return false;
  const targets = new Set([card.a, ...card.alt].map(norm).filter(Boolean));
  for (const t of [...targets]) {
    const short = t.split(' ').slice(1).join(' ');
    if (short.length >= 5) targets.add(short);
  }
  return [...targets].some((t) => closeEnough(g, t));
}

export function createState(players: number, options: PixelOptions, rng: Rng): PixelState {
  if (players < 2 || players > 4) throw new Error('Pixel Rewind needs 2–4 players');
  const total = (PICTURE_COUNTS as readonly number[]).includes(options.pictures ?? 0) ? options.pictures! : 8;
  const cat: PixelCat = CAT_CHOICES.includes(options.cat as PixelCat) ? options.cat! : 'mixed';
  const ids = CARDS.map((_, i) => i).filter((i) => cat === 'mixed' || CARDS[i]!.cat === cat);
  // Mixed: spread across categories so one big category (flags) does not take over.
  let deck: number[];
  if (cat === 'mixed') {
    const byCat = PIXEL_CATS.map(([id]) => shuffle(ids.filter((i) => CARDS[i]!.cat === id), rng));
    deck = [];
    for (let k = 0; deck.length < ids.length; k++) for (const list of shuffle(byCat, rng)) if (list[k] !== undefined) deck.push(list[k]!);
  } else deck = shuffle(ids, rng);
  const seats = Array.from({ length: players }, (_, i) => i);
  return { players, deck, total: Math.min(total, deck.length), idx: 0, step: 0, out: [], passed: [], misses: [], scores: seats.map(() => 0), last: null, result: { kind: 'playing' } };
}

const seatsOf = (s: PixelState) => Array.from({ length: s.players }, (_, i) => i);
const waiting = (s: PixelState) => seatsOf(s).filter((i) => !s.out.includes(i) && !s.passed.includes(i));

function finish(s: PixelState, winner: Seat | null, gain: number, events: GameEvent[]): PixelState {
  const scores = s.scores.map((n, i) => (i === winner ? n + gain : n));
  const last: PixelResult = { card: s.deck[s.idx]!, winner, gain, step: s.step, misses: s.misses };
  events.push({ kind: 'solved', seat: winner ?? undefined, answer: cardOf(s).a });
  const idx = s.idx + 1;
  if (idx >= s.total) {
    const best = Math.max(...scores);
    const top = seatsOf(s).filter((i) => scores[i] === best);
    events.push({ kind: 'win', winners: top });
    return { ...s, scores, last, result: { kind: 'won', winners: top } };
  }
  return { ...s, scores, last, idx, step: 0, out: [], passed: [], misses: [] };
}

function sharpen(s: PixelState, events: GameEvent[]): PixelState {
  const anyoneLeft = seatsOf(s).some((i) => !s.out.includes(i));
  if (s.step >= STEPS - 1 || !anyoneLeft) return finish(s, null, 0, events);
  events.push({ kind: 'sharpen', step: s.step + 1 });
  return { ...s, step: s.step + 1, passed: [] };
}

export function canMove(s: PixelState, seat: Seat): boolean {
  return s.result.kind === 'playing' && waiting(s).includes(seat);
}

export function legalMoves(s: PixelState, seat: Seat): PixelMove[] {
  return canMove(s, seat) ? [{ kind: 'pass', at: atOf(s) }, { kind: 'answer', text: cardOf(s).a, at: atOf(s) }] : [];
}

export function applyMove(state: PixelState, seat: Seat, move: PixelMove): Transition<PixelState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error(state.out.includes(seat) ? 'You are out for this picture.' : 'Wait for it to sharpen.');
  if (move?.at !== undefined && move.at !== atOf(state)) {
    if (move.kind === 'pass' || move.at.split(':')[0] !== String(state.idx)) throw new Error('Too late: that one has moved on.');
  }
  const events: GameEvent[] = [];
  if (move?.kind === 'pass') {
    const s = { ...state, passed: [...state.passed, seat] };
    events.push({ kind: 'pass', seat });
    return { state: waiting(s).length === 0 ? sharpen(s, events) : s, events };
  }
  if (move?.kind !== 'answer' || typeof move.text !== 'string' || !move.text.trim()) throw new Error('Type an answer.');
  const text = move.text.trim().slice(0, 60);
  if (isRight(cardOf(state), text)) return { state: finish(state, seat, pointsAt(state.step), events), events };
  const s: PixelState = { ...state, out: [...state.out, seat], misses: [...state.misses, { seat, guess: text }] };
  events.push({ kind: 'miss', seat, guess: text });
  return { state: waiting(s).length === 0 ? sharpen(s, events) : s, events };
}

export function onTimeout(state: PixelState): Transition<PixelState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: sharpen(state, events), events };
}

/** The computer recognises more as the picture sharpens. */
export function chooseMove(s: PixelState, _seat: Seat, level: AiLevel, rng: Rng): PixelMove {
  const odds = level === 'simple' ? [0.02, 0.08, 0.2, 0.4, 0.6] : [0.06, 0.18, 0.4, 0.65, 0.85];
  return rng() < odds[s.step]! ? { kind: 'answer', text: cardOf(s).a, at: atOf(s) } : { kind: 'pass', at: atOf(s) };
}

export const pixelRules: GameRules<PixelState, PixelMove, PixelOptions> = {
  id: 'pixel',
  minPlayers: 2,
  maxPlayers: 4,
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

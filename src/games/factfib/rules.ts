/**
 * Fact or Fib, 2–4 players.
 *
 * A claim from the '80s, '90s or 2000s appears. Every player secretly calls
 * it Fact or Fib, all at once on their own phone (on one screen, in turn).
 * When everyone has called, or time runs out, the answer is revealed:
 * - Right call: +200, +400 or +600 by difficulty.
 * - Wrong call: lose half. No call: nothing.
 * - Fastest right call: a bonus of half.
 * Highest score after the last card wins. A tie goes to sudden-death cards,
 * played by the tied leaders only, until one of them pulls ahead.
 *
 * Other players' calls stay hidden until the reveal (see the registry).
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { CARDS } from './cards';

export const CARD_OPTIONS = [10, 20] as const;

export interface FactFibOptions {
  cards?: number;
}

export interface Reveal {
  card: number;
  picks: (boolean | null)[];
  gains: number[];
  fastest: Seat | null;
  sudden: boolean;
}

export interface FactFibState {
  players: number;
  /** Card indexes in play order: the match, then sudden-death spares. */
  deck: number[];
  /** Cards in the match before any sudden death. */
  total: number;
  idx: number;
  /** Seats playing this card (everyone, or the tied leaders in sudden death). */
  inPlay: Seat[];
  /** Each seat's call for this card; other seats' calls are hidden online. */
  picks: (boolean | null)[];
  /** Who has locked in, in the order they called. */
  order: Seat[];
  scores: number[];
  last: Reveal | null;
  result: GameStatus;
}

export type FactFibMove = { kind: 'call'; fact: boolean };

export const cardOf = (s: Pick<FactFibState, 'deck' | 'idx'>) => CARDS[s.deck[s.idx]!]!;
export const sudden = (s: Pick<FactFibState, 'idx' | 'total'>) => s.idx >= s.total;

function buildDeck(n: number, rng: Rng): number[] {
  const ids = CARDS.map((_, i) => i);
  const fibs = shuffle(ids.filter((i) => !CARDS[i]!.t), rng);
  const facts = shuffle(ids.filter((i) => CARDS[i]!.t), rng);
  const nFibs = Math.min(fibs.length, Math.round(n * (0.4 + rng() * 0.2)));
  const match = shuffle([...fibs.slice(0, nFibs), ...facts.slice(0, n - nFibs)], rng);
  const spare = shuffle(ids.filter((i) => !match.includes(i)), rng);
  return [...match, ...spare];
}

export function createState(players: number, options: FactFibOptions, rng: Rng): FactFibState {
  if (players < 2 || players > 4) throw new Error('Fact or Fib needs 2–4 players');
  const total = CARD_OPTIONS.includes(options.cards as (typeof CARD_OPTIONS)[number]) ? options.cards! : 10;
  const seats = Array.from({ length: players }, (_, i) => i);
  return { players, deck: buildDeck(total, rng), total, idx: 0, inPlay: seats, picks: seats.map(() => null), order: [], scores: seats.map(() => 0), last: null, result: { kind: 'playing' } };
}

const waiting = (s: FactFibState) => s.inPlay.filter((i) => !s.order.includes(i));

function leaders(scores: number[], among: Seat[]): Seat[] {
  const best = Math.max(...among.map((i) => scores[i]!));
  return among.filter((i) => scores[i] === best);
}

function reveal(s: FactFibState, events: GameEvent[]): FactFibState {
  const card = cardOf(s);
  const gains = s.scores.map(() => 0);
  for (const i of s.inPlay) {
    const p = s.picks[i];
    if (p !== null && p !== undefined) gains[i] = p === card.t ? card.v : -card.v / 2;
  }
  const fastest = s.order.find((i) => s.picks[i] === card.t) ?? null;
  if (fastest !== null) gains[fastest]! += card.v / 2;
  const scores = s.scores.map((n, i) => n + gains[i]!);
  const last: Reveal = { card: s.deck[s.idx]!, picks: [...s.picks], gains, fastest, sudden: sudden(s) };
  events.push({ kind: 'reveal', fact: card.t, fastest: fastest ?? undefined });
  const idx = s.idx + 1;
  const base = { ...s, scores, last, idx, picks: s.picks.map(() => null), order: [] as Seat[] };
  if (idx >= s.total) {
    const pool = idx > s.total ? s.inPlay : s.inPlay.map((_, i) => i);
    const top = leaders(scores, pool);
    // One leader, or no cards left to break the tie: the game ends.
    if (top.length === 1 || idx >= s.deck.length) {
      events.push({ kind: 'win', winners: top });
      return { ...base, idx: s.idx, result: { kind: 'won', winners: top } };
    }
    if (idx === s.total) events.push({ kind: 'sudden', seats: top });
    return { ...base, inPlay: top };
  }
  return base;
}

export function legalMoves(s: FactFibState, seat: Seat): FactFibMove[] {
  return canMove(s, seat) ? [{ kind: 'call', fact: true }, { kind: 'call', fact: false }] : [];
}

/** Everyone still to call this card may call at once. */
export function canMove(s: FactFibState, seat: Seat): boolean {
  return s.result.kind === 'playing' && s.inPlay.includes(seat) && !s.order.includes(seat);
}

export function applyMove(state: FactFibState, seat: Seat, move: FactFibMove): Transition<FactFibState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error('You already called this one.');
  if (move?.kind !== 'call' || typeof move.fact !== 'boolean') throw new Error('Call Fact or Fib.');
  const picks = state.picks.map((p, i) => (i === seat ? move.fact : p));
  const s = { ...state, picks, order: [...state.order, seat] };
  // The call itself is secret: the event says only that this seat locked in.
  const events: GameEvent[] = [{ kind: 'locked', seat }];
  return { state: waiting(s).length === 0 ? reveal(s, events) : s, events };
}

/** Time is up for this card: anyone who has not called gets nothing, and it is revealed. */
export function onTimeout(state: FactFibState): Transition<FactFibState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: reveal(state, events), events };
}

/** The computer "knows" the answer some of the time. */
export function chooseMove(s: FactFibState, _seat: Seat, level: AiLevel, rng: Rng): FactFibMove {
  const right = rng() < (level === 'simple' ? 0.55 : 0.78);
  return { kind: 'call', fact: right ? cardOf(s).t : !cardOf(s).t };
}

export const factFibRules: GameRules<FactFibState, FactFibMove, FactFibOptions> = {
  id: 'factfib',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  // The timer and the computer follow the first player still to call.
  currentSeat: (s) => (s.result.kind === 'playing' ? (waiting(s)[0] ?? null) : null),
  canMove,
  // One clock per card, however many players call during it.
  turnKey: (s) => `${s.idx}`,
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

/** Hide other players' calls until the reveal. */
export function redactFactFib(s: FactFibState, seat: Seat | null, over: boolean): FactFibState {
  if (over) return s;
  return { ...s, picks: s.picks.map((p, i) => (i === seat ? p : null)) };
}

/**
 * Time Capsule, 2–4 players.
 *
 * An event appears. Every player secretly picks the year it happened, all at
 * once on their own phone (on one screen, in turn). When everyone has locked
 * in, or time runs out, the year is revealed:
 * - The closest guess wins the event's 200, 400 or 600. Players equally close share the win.
 * - An exact year pays double.
 * - The last event of the match is worth double.
 * Highest score after the last event wins. A tie goes to sudden-death events,
 * played by the tied leaders only, until one of them pulls ahead.
 *
 * Other players' guesses stay hidden until the reveal (see the registry).
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { EVENTS } from './events';

export const EVENT_OPTIONS = [8, 12] as const;
export const ERAS = ['all', 'classic', 'now'] as const;
export type Era = (typeof ERAS)[number];
export const MIN_YEAR = 1980;
export const MAX_YEAR = 2025;

export interface TimeCapsuleOptions {
  events?: number;
  era?: Era;
}

export interface CapsuleReveal {
  event: number;
  guesses: (number | null)[];
  gains: number[];
  sudden: boolean;
  double: boolean;
}

export interface TimeCapsuleState {
  players: number;
  era: Era;
  /** Event indexes in play order: the match, then sudden-death spares. */
  deck: number[];
  total: number;
  idx: number;
  inPlay: Seat[];
  /** Each seat's year for this event; other seats' years are hidden online. */
  guesses: (number | null)[];
  order: Seat[];
  scores: number[];
  last: CapsuleReveal | null;
  result: GameStatus;
}

export type TimeCapsuleMove = { kind: 'guess'; year: number };

export const eventOf = (s: Pick<TimeCapsuleState, 'deck' | 'idx'>) => EVENTS[s.deck[s.idx]!]!;
export const isSudden = (s: Pick<TimeCapsuleState, 'idx' | 'total'>) => s.idx >= s.total;
/** The last event of the match (not sudden death) is worth double. */
export const isDouble = (s: Pick<TimeCapsuleState, 'idx' | 'total'>) => s.idx === s.total - 1;

/** The years an era's events span, for the year picker. */
export function yearRange(era: Era): [number, number] {
  const ys = EVENTS.filter((e) => era === 'all' || e.era === era).map((e) => e.y);
  return [Math.min(...ys), Math.max(...ys)];
}

export function createState(players: number, options: TimeCapsuleOptions, rng: Rng): TimeCapsuleState {
  if (players < 2 || players > 4) throw new Error('Time Capsule needs 2–4 players');
  const total = EVENT_OPTIONS.includes(options.events as (typeof EVENT_OPTIONS)[number]) ? options.events! : 12;
  const era: Era = ERAS.includes(options.era as Era) ? options.era! : 'all';
  const ids = EVENTS.flatMap((e, i) => (era === 'all' || e.era === era ? [i] : []));
  const seats = Array.from({ length: players }, (_, i) => i);
  return { players, era, deck: shuffle(ids, rng), total, idx: 0, inPlay: seats, guesses: seats.map(() => null), order: [], scores: seats.map(() => 0), last: null, result: { kind: 'playing' } };
}

const waiting = (s: TimeCapsuleState) => s.inPlay.filter((i) => !s.order.includes(i));

function leaders(scores: number[], among: Seat[]): Seat[] {
  const best = Math.max(...among.map((i) => scores[i]!));
  return among.filter((i) => scores[i] === best);
}

function reveal(s: TimeCapsuleState, events: GameEvent[]): TimeCapsuleState {
  const ev = eventOf(s);
  const double = isDouble(s);
  const gains = s.scores.map(() => 0);
  const dist = (i: Seat) => (s.guesses[i] === null || s.guesses[i] === undefined ? Infinity : Math.abs(s.guesses[i]! - ev.y));
  const best = Math.min(...s.inPlay.map(dist));
  if (best !== Infinity) {
    for (const i of s.inPlay) if (dist(i) === best) gains[i] = ev.v * (best === 0 ? 2 : 1) * (double ? 2 : 1);
  }
  const scores = s.scores.map((n, i) => n + gains[i]!);
  const last: CapsuleReveal = { event: s.deck[s.idx]!, guesses: [...s.guesses], gains, sudden: isSudden(s), double };
  events.push({ kind: 'reveal', year: ev.y });
  const idx = s.idx + 1;
  const base = { ...s, scores, last, idx, guesses: s.guesses.map(() => null), order: [] as Seat[] };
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

/** Everyone still to guess this event may guess at once. */
export function canMove(s: TimeCapsuleState, seat: Seat): boolean {
  return s.result.kind === 'playing' && s.inPlay.includes(seat) && !s.order.includes(seat);
}

export function legalMoves(s: TimeCapsuleState, seat: Seat): TimeCapsuleMove[] {
  if (!canMove(s, seat)) return [];
  const [lo, hi] = yearRange(s.era);
  return Array.from({ length: hi - lo + 1 }, (_, i) => ({ kind: 'guess', year: lo + i }));
}

export function applyMove(state: TimeCapsuleState, seat: Seat, move: TimeCapsuleMove): Transition<TimeCapsuleState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error('You already locked in.');
  const y = move?.year;
  if (move?.kind !== 'guess' || !Number.isInteger(y) || y < MIN_YEAR || y > MAX_YEAR) throw new Error('Pick a year.');
  const guesses = state.guesses.map((g, i) => (i === seat ? y : g));
  const s = { ...state, guesses, order: [...state.order, seat] };
  // The year itself is secret: the event says only that this seat locked in.
  const events: GameEvent[] = [{ kind: 'locked', seat }];
  return { state: waiting(s).length === 0 ? reveal(s, events) : s, events };
}

/** Time is up: anyone who has not locked in gets nothing, and the year is revealed. */
export function onTimeout(state: TimeCapsuleState): Transition<TimeCapsuleState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: reveal(state, events), events };
}

/** The computer remembers roughly when it happened. */
export function chooseMove(s: TimeCapsuleState, _seat: Seat, level: AiLevel, rng: Rng): TimeCapsuleMove {
  const spread = level === 'simple' ? 6 : 2;
  const off = Math.round((rng() * 2 - 1) * spread);
  const [lo, hi] = yearRange(s.era);
  return { kind: 'guess', year: Math.min(hi, Math.max(lo, eventOf(s).y + off)) };
}

export const timeCapsuleRules: GameRules<TimeCapsuleState, TimeCapsuleMove, TimeCapsuleOptions> = {
  id: 'timecapsule',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? (waiting(s)[0] ?? null) : null),
  canMove,
  // One clock per event, however many players guess during it.
  turnKey: (s) => `${s.idx}`,
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

/** Hide other players' years until the reveal. */
export function redactTimeCapsule(s: TimeCapsuleState, seat: Seat | null, over: boolean): TimeCapsuleState {
  if (over) return s;
  return { ...s, guesses: s.guesses.map((g, i) => (i === seat ? g : null)) };
}

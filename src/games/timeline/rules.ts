/**
 * Timeline Wars, 2–4 players, taking turns.
 *
 * A shared timeline starts with one event and its year. On your turn you draw
 * an event without its year and pick the gap where it belongs.
 * - Right: its 200, 400 or 600 goes into your pot and the card joins the
 *   timeline. Then bank the pot, or push your luck with another card.
 * - Wrong (or out of time): the pot is lost, the card is placed where it
 *   really goes, and the turn passes.
 * Each player gets the same number of turns; the highest score wins.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { EVENTS } from '../timecapsule/events';
import { ERAS, type Era } from '../timecapsule/rules';

export const TURN_OPTIONS = [4, 6] as const;

export interface TimelineOptions {
  turns?: number;
  era?: Era;
}

export interface Placement {
  seat: Seat;
  card: number;
  gap: number;
  right: boolean;
  /** Banked points, or the pot lost. */
  points: number;
  kind: 'placed' | 'missed' | 'banked';
}

export interface TimelineState {
  players: number;
  era: Era;
  deck: number[];
  next: number;
  /** Event indexes in year order. */
  line: number[];
  turn: Seat;
  /** Turns taken so far, across all players. */
  turnsTaken: number;
  turnsEach: number;
  phase: 'place' | 'decide';
  card: number;
  pot: number;
  /** Cards placed this turn, so a late tap never lands on the next card. */
  streak: number;
  scores: number[];
  last: Placement | null;
  result: GameStatus;
}

export type TimelineMove = { kind: 'place'; gap: number; at?: string } | { kind: 'bank'; at?: string } | { kind: 'push'; at?: string };

export const yearOf = (i: number) => EVENTS[i]!.y;
export const atOf = (s: Pick<TimelineState, 'turnsTaken' | 'streak' | 'phase'>) => `${s.turnsTaken}:${s.streak}:${s.phase}`;

/** Gap g sits between line[g - 1] and line[g]. Equal years fit on either side. */
export function fits(line: number[], gap: number, card: number): boolean {
  const y = yearOf(card);
  const lo = gap > 0 ? yearOf(line[gap - 1]!) : -Infinity;
  const hi = gap < line.length ? yearOf(line[gap]!) : Infinity;
  return lo <= y && y <= hi;
}

function insert(line: number[], card: number): number[] {
  const y = yearOf(card);
  const at = line.findIndex((i) => yearOf(i) > y);
  return at < 0 ? [...line, card] : [...line.slice(0, at), card, ...line.slice(at)];
}

export function createState(players: number, options: TimelineOptions, rng: Rng): TimelineState {
  if (players < 2 || players > 4) throw new Error('Timeline Wars needs 2–4 players');
  const turnsEach = TURN_OPTIONS.includes(options.turns as (typeof TURN_OPTIONS)[number]) ? options.turns! : 4;
  const era: Era = ERAS.includes(options.era as Era) ? options.era! : 'all';
  const deck = shuffle(EVENTS.flatMap((e, i) => (era === 'all' || e.era === era ? [i] : [])), rng);
  return { players, era, deck, next: 2, line: [deck[0]!], turn: 0, turnsTaken: 0, turnsEach, phase: 'place', card: deck[1]!, pot: 0, streak: 0, scores: Array(players).fill(0), last: null, result: { kind: 'playing' } };
}

/** Draw the next card; the deck is far larger than any game needs. */
function draw(s: TimelineState): Pick<TimelineState, 'card' | 'next'> {
  return { card: s.deck[s.next % s.deck.length]!, next: s.next + 1 };
}

function endTurn(s: TimelineState, events: GameEvent[]): TimelineState {
  const turnsTaken = s.turnsTaken + 1;
  const base: TimelineState = { ...s, ...draw(s), turnsTaken, turn: (s.turn + 1) % s.players, phase: 'place', pot: 0, streak: 0 };
  if (turnsTaken >= s.turnsEach * s.players) {
    const best = Math.max(...s.scores);
    const winners = s.scores.flatMap((n, i) => (n === best ? [i] : []));
    events.push({ kind: 'win', winners });
    return { ...base, turnsTaken: s.turnsTaken, result: { kind: 'won', winners } };
  }
  return base;
}

export function legalMoves(s: TimelineState, seat: Seat): TimelineMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  const at = atOf(s);
  if (s.phase === 'decide') return [{ kind: 'bank', at }, { kind: 'push', at }];
  return Array.from({ length: s.line.length + 1 }, (_, gap) => ({ kind: 'place', gap, at }));
}

export function applyMove(state: TimelineState, seat: Seat, move: TimelineMove): Transition<TimelineState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('Not your turn.');
  if (move?.at !== undefined && move.at !== atOf(state)) throw new Error('Too late: that card has moved on.');
  const events: GameEvent[] = [];
  if (state.phase === 'decide') {
    if (move?.kind === 'push') {
      events.push({ kind: 'push', seat });
      return { state: { ...state, ...draw(state), phase: 'place' }, events };
    }
    if (move?.kind !== 'bank') throw new Error('Bank or push.');
    const scores = state.scores.map((n, i) => (i === seat ? n + state.pot : n));
    const last: Placement = { seat, card: state.card, gap: -1, right: true, points: state.pot, kind: 'banked' };
    events.push({ kind: 'bank', seat, points: state.pot });
    return { state: endTurn({ ...state, scores, last }, events), events };
  }
  const gap = move?.kind === 'place' ? move.gap : NaN;
  if (!Number.isInteger(gap) || gap < 0 || gap > state.line.length) throw new Error('Pick a gap.');
  return place(state, seat, gap, events);
}

function place(state: TimelineState, seat: Seat, gap: number, events: GameEvent[]): Transition<TimelineState> {
  const right = gap >= 0 && fits(state.line, gap, state.card);
  const line = insert(state.line, state.card);
  if (right) {
    const pot = state.pot + EVENTS[state.card]!.v;
    events.push({ kind: 'placed', seat, year: yearOf(state.card) });
    const last: Placement = { seat, card: state.card, gap, right, points: pot, kind: 'placed' };
    return { state: { ...state, line, pot, phase: 'decide', streak: state.streak + 1, last }, events };
  }
  events.push({ kind: 'missed', seat, year: yearOf(state.card) });
  const last: Placement = { seat, card: state.card, gap, right, points: state.pot, kind: 'missed' };
  return { state: endTurn({ ...state, line, last }, events), events };
}

/** Out of time: an unplaced card counts as wrong; an undecided pot is banked. */
export function onTimeout(state: TimelineState): Transition<TimelineState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  if (state.phase === 'decide') return applyMove(state, state.turn, { kind: 'bank' });
  return place(state, state.turn, -1, []);
}

export function chooseMove(s: TimelineState, _seat: Seat, level: AiLevel, rng: Rng): TimelineMove {
  const at = atOf(s);
  if (s.phase === 'decide') return { kind: rng() < (level === 'simple' ? 0.35 : 0.55) && s.pot < 1000 ? 'push' : 'bank', at };
  const good = Array.from({ length: s.line.length + 1 }, (_, g) => g).filter((g) => fits(s.line, g, s.card));
  const right = rng() < (level === 'simple' ? 0.5 : 0.75);
  return { kind: 'place', gap: right ? good[0]! : Math.floor(rng() * (s.line.length + 1)), at };
}

export const timelineRules: GameRules<TimelineState, TimelineMove, TimelineOptions> = {
  id: 'timeline',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

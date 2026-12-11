/**
 * Bid & Prove, 2–4 players.
 *
 * A topic appears ("Name the Seven Dwarfs"). Everyone secretly bids how many
 * answers they can name. The highest bid (first to lock in breaks a tie) has
 * to prove it: type that many answers from our list before the clock runs out.
 * - Proved: +100 per answer bid.
 * - Fell short: the other players share 50 per answer bid.
 * Most points after the last topic wins (a tie is shared).
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { closeEnough, norm } from '../answers';
import { LISTS, type BidList } from './lists';

export const ROUND_OPTIONS = [5, 8] as const;
export const MIN_BID = 2;
export const MAX_BID = 20;
/** Categories whose answers are people or characters: a first or last name alone counts. */
const NAME_CATS = new Set(['TV', 'Music', 'Sports', 'Games']);

export interface BidProveOptions {
  rounds?: number;
}

export interface RoundResult {
  list: number;
  holder: Seat;
  bid: number;
  found: number[];
  ok: boolean;
  gains: number[];
  bids: (number | null)[];
}

export interface BidProveState {
  players: number;
  deck: number[];
  rounds: number;
  round: number;
  phase: 'bid' | 'prove';
  bids: (number | null)[];
  /** Order seats locked their bids, for breaking ties. */
  order: Seat[];
  holder: Seat | null;
  bid: number;
  /** Indexes of answers found so far. */
  found: number[];
  /** Typed guesses that matched nothing, shown to everyone. */
  misses: string[];
  scores: number[];
  last: RoundResult | null;
  result: GameStatus;
}

export type BidProveMove = { kind: 'bid'; n: number } | { kind: 'name'; text: string; round?: number } | { kind: 'stop' };

export const listOf = (s: Pick<BidProveState, 'deck' | 'round'>): BidList => LISTS[s.deck[s.round]!]!;
export const maxBid = (l: BidList) => Math.min(MAX_BID, l.answers.length);

/** The forms of an answer we accept: the whole thing, the part before or inside brackets, and for names a first or last name. */
export function forms(l: BidList, answer: string): string[] {
  const out = [answer, answer.split('(')[0]!];
  const inside = answer.match(/\(([^)]+)\)/);
  if (inside) out.push(inside[1]!);
  if (NAME_CATS.has(l.cat)) {
    const words = norm(answer.split('(')[0]!).split(' ');
    if (words.length >= 2 && words.length <= 3) {
      if (words[0]!.length >= 3 && !/^(mr|mrs|dr|lt|uncle|aunt|the|king|grandpa|mama|big)$/.test(words[0]!)) out.push(words[0]!);
      if (words[words.length - 1]!.length >= 4) out.push(words[words.length - 1]!);
    }
  }
  return [...new Set(out.map(norm).filter(Boolean))];
}

/** Which answer a guess names, or -1. Answers already found do not count again. */
export function matchAnswer(l: BidList, text: string, found: readonly number[]): number {
  const g = norm(text);
  if (!g) return -1;
  // Prefer an exact match over a typo, so "Iron Man 2" never counts as "Iron Man 3".
  for (const strict of [true, false]) {
    for (let i = 0; i < l.answers.length; i++) {
      if (found.includes(i)) continue;
      if (forms(l, l.answers[i]!).some((f) => (strict ? f === g || f.replace(/ /g, '') === g.replace(/ /g, '') : closeEnough(g, f)))) return i;
    }
  }
  return -1;
}

export function createState(players: number, options: BidProveOptions, rng: Rng): BidProveState {
  if (players < 2 || players > 4) throw new Error('Bid & Prove needs 2–4 players');
  const rounds = ROUND_OPTIONS.includes(options.rounds as (typeof ROUND_OPTIONS)[number]) ? options.rounds! : 5;
  const seats = Array.from({ length: players }, (_, i) => i);
  return { players, deck: shuffle(LISTS.map((_, i) => i), rng).slice(0, rounds), rounds, round: 0, phase: 'bid', bids: seats.map(() => null), order: [], holder: null, bid: 0, found: [], misses: [], scores: seats.map(() => 0), last: null, result: { kind: 'playing' } };
}

const allSeats = (s: BidProveState) => s.scores.map((_, i) => i);
const waitingBids = (s: BidProveState) => allSeats(s).filter((i) => !s.order.includes(i));

/** Everyone has bid (or time ran out): the highest bid proves it. */
function startProve(s: BidProveState, events: GameEvent[]): BidProveState {
  const l = listOf(s);
  // Nobody bid in time: the first player in the rotation must prove the minimum.
  const bidders = s.order.length ? s.order : [s.round % s.players];
  const bids = s.bids.map((b, i) => (b === null && !s.order.length && i === bidders[0] ? MIN_BID : b));
  let holder = bidders[0]!;
  for (const i of bidders) if ((bids[i] ?? 0) > (bids[holder] ?? 0)) holder = i;
  const bid = Math.min(maxBid(l), bids[holder] ?? MIN_BID);
  events.push({ kind: 'prove', seat: holder, bid });
  return { ...s, bids, phase: 'prove', holder, bid };
}

function settle(s: BidProveState, ok: boolean, events: GameEvent[]): BidProveState {
  const holder = s.holder!;
  const gains = s.scores.map(() => 0);
  if (ok) gains[holder] = s.bid * 100;
  else {
    const rivals = allSeats(s).filter((i) => i !== holder);
    const each = Math.round((s.bid * 50) / rivals.length / 10) * 10;
    for (const i of rivals) gains[i] = each;
  }
  const scores = s.scores.map((n, i) => n + gains[i]!);
  const last: RoundResult = { list: s.deck[s.round]!, holder, bid: s.bid, found: s.found, ok, gains, bids: s.bids };
  events.push({ kind: 'settled', seat: holder, ok });
  const round = s.round + 1;
  const base: BidProveState = { ...s, scores, last, round, phase: 'bid', bids: s.bids.map(() => null), order: [], holder: null, bid: 0, found: [], misses: [] };
  if (round >= s.rounds) {
    const best = Math.max(...scores);
    const winners = allSeats(s).filter((i) => scores[i] === best);
    events.push({ kind: 'win', winners });
    return { ...base, round: s.round, result: { kind: 'won', winners } };
  }
  return base;
}

export function canMove(s: BidProveState, seat: Seat): boolean {
  if (s.result.kind !== 'playing') return false;
  return s.phase === 'bid' ? waitingBids(s).includes(seat) : s.holder === seat;
}

export function legalMoves(s: BidProveState, seat: Seat): BidProveMove[] {
  if (!canMove(s, seat)) return [];
  if (s.phase === 'prove') return [{ kind: 'stop' }];
  return Array.from({ length: maxBid(listOf(s)) - MIN_BID + 1 }, (_, i) => ({ kind: 'bid', n: MIN_BID + i }));
}

export function applyMove(state: BidProveState, seat: Seat, move: BidProveMove): Transition<BidProveState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error(state.phase === 'bid' ? 'You already bid.' : 'Only the high bidder names answers.');
  const events: GameEvent[] = [];
  if (state.phase === 'bid') {
    const n = move?.kind === 'bid' ? move.n : NaN;
    if (!Number.isInteger(n) || n < MIN_BID || n > maxBid(listOf(state))) throw new Error('Pick a bid.');
    const s = { ...state, bids: state.bids.map((b, i) => (i === seat ? n : b)), order: [...state.order, seat] };
    events.push({ kind: 'locked', seat });
    return { state: waitingBids(s).length === 0 ? startProve(s, events) : s, events };
  }
  if (move?.kind === 'stop') return { state: settle(state, false, events), events };
  if (move?.kind !== 'name' || typeof move.text !== 'string' || !move.text.trim()) throw new Error('Type an answer.');
  if (move.round !== undefined && move.round !== state.round) throw new Error('Too late: that round is over.');
  const text = move.text.trim().slice(0, 60);
  const i = matchAnswer(listOf(state), text, state.found);
  if (i < 0) {
    events.push({ kind: 'miss', seat, text });
    return { state: { ...state, misses: [...state.misses, text].slice(-6) }, events };
  }
  const s = { ...state, found: [...state.found, i] };
  events.push({ kind: 'hit', seat, answer: listOf(state).answers[i] });
  return { state: s.found.length >= s.bid ? settle(s, true, events) : s, events };
}

/** Bidding time is up: bid as it stands. Proving time is up: fell short. */
export function onTimeout(state: BidProveState): Transition<BidProveState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: state.phase === 'bid' ? startProve(state, events) : settle(state, false, events), events };
}

/** The computer bids what it thinks it knows, then names answers it knows. */
export function chooseMove(s: BidProveState, _seat: Seat, level: AiLevel, rng: Rng): BidProveMove {
  const l = listOf(s);
  const know = level === 'simple' ? 0.35 : 0.6;
  if (s.phase === 'bid') {
    const guess = Math.round(l.answers.length * know * (0.6 + rng() * 0.6));
    return { kind: 'bid', n: Math.max(MIN_BID, Math.min(maxBid(l), guess)) };
  }
  const left = l.answers.map((_, i) => i).filter((i) => !s.found.includes(i));
  if (!left.length || rng() > know + 0.25) return { kind: 'stop' };
  return { kind: 'name', text: l.answers[left[Math.floor(rng() * left.length)]!]!, round: s.round };
}

export const bidProveRules: GameRules<BidProveState, BidProveMove, BidProveOptions> = {
  id: 'bidprove',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind !== 'playing' ? null : s.phase === 'bid' ? (waitingBids(s)[0] ?? null) : s.holder),
  canMove,
  // One clock for the bidding, one for the proving, however many answers are typed.
  turnKey: (s) => `${s.round}:${s.phase}`,
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

/** Hide other players' bids until everyone has bid. */
export function redactBidProve(s: BidProveState, seat: Seat | null, over: boolean): BidProveState {
  if (over || s.phase !== 'bid') return s;
  return { ...s, bids: s.bids.map((b, i) => (i === seat ? b : null)) };
}

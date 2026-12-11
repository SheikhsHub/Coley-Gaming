/**
 * Auction House, 2–4 players.
 *
 * Each lot is a trivia category. Players bid on it before seeing the question.
 * - Bidding goes round the table from the hot seat (it moves every lot). On your
 *   go, raise the bid or pass; a pass drops you out of this lot. The first bid
 *   opens at 200, 400 or 600 and every raise adds half that.
 * - When everyone else has passed, the lot is sold. Nobody bids at all: the hot
 *   seat is stuck with it at the opening bid.
 * - You can't bid more than your score plus twice the opening bid.
 * - The buyer answers. Right: win the bid. Wrong or out of time: lose it, and
 *   everyone else may secretly try to steal for half (a wrong steal costs half).
 * Every 4th lot is a Mystery Lot (category hidden until sold). The last lot is
 * the Grand Lot: a right answer pays double. Highest score wins; a tie is shared.
 *
 * Steal answers stay hidden until they are scored (see the registry).
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { closeEnough, norm } from '../answers';
import { CATEGORIES, QUESTIONS, type AuctionQuestion } from './questions';

export const LOT_OPTIONS = [8, 12] as const;
export const PACKS = ['all', 'nostalgia', 'now', 'brain'] as const;
export type PackOption = (typeof PACKS)[number];
export const LEVELS = ['medium', 'challenging', 'hard'] as const;
export type AuctionLevel = (typeof LEVELS)[number];
export const OPENING: Record<AuctionLevel, number> = { medium: 200, challenging: 400, hard: 600 };
/** Question values each level draws from, best first. */
const TIERS: Record<AuctionLevel, number[][]> = { medium: [[200, 400]], challenging: [[400], [200, 600]], hard: [[600], [400]] };
export const MAX_ANSWER = 60;

export interface AuctionOptions {
  lots?: number;
  pack?: PackOption;
  level?: AuctionLevel;
}

export interface LotResult {
  question: number;
  buyer: Seat;
  bid: number;
  forced: boolean;
  answer: string | null;
  right: boolean;
  steals: (string | null)[];
  thief: Seat | null;
  gains: number[];
  grand: boolean;
}

export interface AuctionState {
  players: number;
  level: AuctionLevel;
  deck: number[];
  total: number;
  idx: number;
  phase: 'bid' | 'answer' | 'steal';
  hot: Seat;
  /** Whose go it is to raise or pass. */
  turn: Seat;
  bid: number;
  top: Seat | null;
  forced: boolean;
  passed: Seat[];
  /** The buyer's wrong answer, shown to everyone during the steal. */
  answer: string | null;
  /** Steal answers ('' = no steal); other seats' are hidden online. */
  steals: (string | null)[];
  order: Seat[];
  scores: number[];
  last: LotResult | null;
  result: GameStatus;
}

export type AuctionMove =
  | { kind: 'raise'; at?: string }
  | { kind: 'pass'; at?: string }
  | { kind: 'answer'; text: string; at?: string }
  | { kind: 'steal'; text: string; at?: string }
  | { kind: 'skip'; at?: string };

export const questionOf = (s: Pick<AuctionState, 'deck' | 'idx'>): AuctionQuestion => QUESTIONS[s.deck[s.idx]!]!;
export const categoryOf = (q: AuctionQuestion) => CATEGORIES[q.cat] ?? q.cat;
export const isGrand = (s: Pick<AuctionState, 'idx' | 'total'>) => s.idx === s.total - 1;
export const isMystery = (s: Pick<AuctionState, 'idx' | 'total'>) => !isGrand(s) && s.idx % 4 === 3;
export const raiseBy = (s: Pick<AuctionState, 'level'>) => OPENING[s.level] / 2;
/** The most a seat may bid. */
export const capOf = (s: Pick<AuctionState, 'level' | 'scores'>, seat: Seat) => Math.max(0, s.scores[seat]!) + 2 * OPENING[s.level];
/** The bid a raise would make. */
export const nextBid = (s: Pick<AuctionState, 'top' | 'bid' | 'level'>) => (s.top === null ? OPENING[s.level] : s.bid + raiseBy(s));
export const atOf = (s: Pick<AuctionState, 'idx' | 'phase' | 'bid' | 'turn' | 'top'>) => `${s.idx}:${s.phase}:${s.bid}:${s.turn}:${s.top}`;

function buildDeck(pack: PackOption, level: AuctionLevel, total: number, rng: Rng): number[] {
  const deck: number[] = [];
  const used = new Set<string>();
  for (const vals of TIERS[level]) {
    const pool = shuffle(
      QUESTIONS.flatMap((q, i) => ((pack === 'all' || q.pack === pack) && vals.includes(q.v) ? [i] : [])),
      rng,
    );
    // A different category every lot until they run out.
    for (let pass = 0; pass < 3 && deck.length < total; pass++) {
      for (const i of pool) {
        if (deck.length >= total) break;
        if (deck.includes(i) || (pass === 0 && used.has(QUESTIONS[i]!.cat))) continue;
        used.add(QUESTIONS[i]!.cat);
        deck.push(i);
      }
    }
    if (deck.length >= total) break;
  }
  return deck;
}

export function createState(players: number, options: AuctionOptions, rng: Rng): AuctionState {
  if (players < 2 || players > 4) throw new Error('Auction House needs 2–4 players');
  const total = LOT_OPTIONS.includes(options.lots as (typeof LOT_OPTIONS)[number]) ? options.lots! : 8;
  const pack: PackOption = PACKS.includes(options.pack as PackOption) ? options.pack! : 'all';
  const level: AuctionLevel = LEVELS.includes(options.level as AuctionLevel) ? options.level! : 'medium';
  return {
    players,
    level,
    deck: buildDeck(pack, level, total, rng),
    total,
    idx: 0,
    phase: 'bid',
    hot: 0,
    turn: 0,
    bid: OPENING[level],
    top: null,
    forced: false,
    passed: [],
    answer: null,
    steals: Array.from({ length: players }, () => null),
    order: [],
    scores: Array.from({ length: players }, () => 0),
    last: null,
    result: { kind: 'playing' },
  };
}

const digits = (t: string) => t.match(/\d+/g)?.join(' ') ?? '';
const words = (t: string) => t.split(' ').filter(Boolean);
const contains = (big: string[], small: string[]) => small.length > 0 && big.some((_, i) => small.every((w, j) => big[i + j] === w));

/** The answer or an accepted alternative, with a typo or a few extra words allowed. */
export function isRight(text: string, q: Pick<AuctionQuestion, 'a' | 'alt'>): boolean {
  const g = norm(text);
  if (!g) return false;
  const forms = [q.a, q.a.replace(/\(.*?\)/g, ''), ...(q.alt ?? [])].map(norm).filter(Boolean);
  return forms.some((f) => {
    if (digits(g) !== digits(f)) return false;
    if (closeEnough(g, f)) return true;
    const gw = words(g);
    const fw = words(f);
    return f.replace(/ /g, '').length >= 3 && contains(gw, fw) && gw.length <= fw.length + 3;
  });
}

const seatsOf = (s: AuctionState) => Array.from({ length: s.players }, (_, i) => i);
const thieves = (s: AuctionState) => seatsOf(s).filter((i) => i !== s.top);

function waiting(s: AuctionState): Seat[] {
  if (s.result.kind !== 'playing') return [];
  if (s.phase === 'bid') return [s.turn];
  if (s.phase === 'answer') return s.top === null ? [] : [s.top];
  return thieves(s).filter((i) => !s.order.includes(i));
}

/** The next seat after `from` still in the bidding, or null if the lot is sold. */
function nextBidder(s: AuctionState, from: Seat): Seat | null {
  for (let k = 1; k <= s.players; k++) {
    const i = (from + k) % s.players;
    if (!s.passed.includes(i) && i !== s.top) return i;
  }
  return null;
}

function sell(s: AuctionState, events: GameEvent[]): AuctionState {
  const forced = s.top === null;
  const top = forced ? s.hot : s.top!;
  events.push({ kind: 'sold', seat: top });
  return { ...s, phase: 'answer', top, forced, bid: forced ? OPENING[s.level] : s.bid };
}

function finish(s: AuctionState, right: boolean, thief: Seat | null, events: GameEvent[]): AuctionState {
  const buyer = s.top!;
  const pay = isGrand(s) ? 2 * s.bid : s.bid;
  const half = Math.round(s.bid / 2);
  const gains = s.scores.map(() => 0);
  gains[buyer] = right ? pay : -s.bid;
  if (!right) {
    for (const i of thieves(s)) {
      const t = s.steals[i];
      if (!t) continue;
      gains[i] = i === thief ? half : isRight(t, questionOf(s)) ? 0 : -half;
    }
  }
  const scores = s.scores.map((n, i) => n + gains[i]!);
  const last: LotResult = { question: s.deck[s.idx]!, buyer, bid: s.bid, forced: s.forced, answer: s.answer, right, steals: [...s.steals], thief, gains, grand: isGrand(s) };
  events.push({ kind: 'lot', right, thief });
  const hot = (s.hot + 1) % s.players;
  const base: AuctionState = {
    ...s,
    scores,
    last,
    phase: 'bid',
    hot,
    turn: hot,
    bid: OPENING[s.level],
    top: null,
    forced: false,
    passed: [],
    answer: null,
    steals: s.steals.map(() => null),
    order: [],
  };
  if (s.idx + 1 >= s.total) {
    const best = Math.max(...scores);
    const winners = seatsOf(s).filter((i) => scores[i] === best);
    events.push({ kind: 'win', winners });
    return { ...base, result: { kind: 'won', winners } };
  }
  return { ...base, idx: s.idx + 1 };
}

function settleSteal(s: AuctionState, events: GameEvent[]): AuctionState {
  const thief = s.order.find((i) => isRight(s.steals[i] ?? '', questionOf(s))) ?? null;
  return finish(s, false, thief, events);
}

function wrong(s: AuctionState, text: string | null, events: GameEvent[]): AuctionState {
  const next = { ...s, phase: 'steal' as const, answer: text, order: [], steals: s.steals.map(() => null) };
  events.push({ kind: 'miss', seat: s.top ?? undefined });
  return next;
}

export function canMove(s: AuctionState, seat: Seat): boolean {
  return waiting(s).includes(seat);
}

export function legalMoves(s: AuctionState, seat: Seat): AuctionMove[] {
  if (!canMove(s, seat)) return [];
  if (s.phase === 'bid') return nextBid(s) <= capOf(s, seat) ? [{ kind: 'pass' }, { kind: 'raise' }] : [{ kind: 'pass' }];
  const q = questionOf(s);
  if (s.phase === 'answer') return [{ kind: 'answer', text: q.a }];
  return [{ kind: 'skip' }, { kind: 'steal', text: q.a }];
}

export function applyMove(state: AuctionState, seat: Seat, move: AuctionMove): Transition<AuctionState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (move?.at !== undefined && move.at !== atOf(state)) throw new Error('Too late, the auction moved on.');
  if (!canMove(state, seat)) throw new Error(state.phase === 'steal' ? 'You already locked in.' : 'It’s not your turn.');
  const events: GameEvent[] = [];
  const clean = (t: unknown) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, MAX_ANSWER) : '');
  if (state.phase === 'bid') {
    if (move?.kind === 'raise') {
      const bid = nextBid(state);
      if (bid > capOf(state, seat)) throw new Error('That’s more than you can bid.');
      const s = { ...state, bid, top: seat };
      events.push({ kind: 'raise', seat, bid });
      const n = nextBidder(s, seat);
      return { state: n === null ? sell(s, events) : { ...s, turn: n }, events };
    }
    if (move?.kind !== 'pass') throw new Error('Raise or pass.');
    const s = { ...state, passed: [...state.passed, seat] };
    events.push({ kind: 'pass', seat });
    const n = nextBidder(s, seat);
    return { state: n === null ? sell(s, events) : { ...s, turn: n }, events };
  }
  if (state.phase === 'answer') {
    const text = clean(move?.kind === 'answer' ? move.text : '');
    if (move?.kind !== 'answer' || !norm(text)) throw new Error('Type an answer.');
    if (isRight(text, questionOf(state))) return { state: finish({ ...state, answer: text }, true, null, events), events };
    return { state: wrong(state, text, events), events };
  }
  let text = '';
  if (move?.kind === 'steal') {
    text = clean(move.text);
    if (!norm(text)) throw new Error('Type an answer, or skip.');
  } else if (move?.kind !== 'skip') throw new Error('Steal or skip.');
  const s = { ...state, steals: state.steals.map((t, i) => (i === seat ? text : t)), order: [...state.order, seat] };
  events.push({ kind: 'locked', seat });
  return { state: waiting(s).length ? s : settleSteal(s, events), events };
}

/** Time is up: a bidder passes, a buyer is wrong, a steal goes with the answers that are in. */
export function onTimeout(state: AuctionState): Transition<AuctionState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  if (state.phase === 'bid') return applyMove(state, state.turn, { kind: 'pass' });
  if (state.phase === 'answer') return { state: wrong(state, null, events), events };
  return { state: settleSteal(state, events), events };
}

/** The computer bids when it is ahead or the bid is cheap, and knows answers some of the time. */
export function chooseMove(s: AuctionState, seat: Seat, level: AiLevel, rng: Rng): AuctionMove {
  const at = atOf(s);
  const q = questionOf(s);
  const knows = rng() < (level === 'simple' ? 0.5 : 0.75) - (q.v - 200) / 2000;
  if (s.phase === 'bid') {
    const bid = nextBid(s);
    const keen = bid <= OPENING[s.level] * (level === 'simple' ? 1.5 : 2) && rng() < 0.6;
    return bid <= capOf(s, seat) && keen ? { kind: 'raise', at } : { kind: 'pass', at };
  }
  if (s.phase === 'answer') return { kind: 'answer', text: knows ? q.a : 'No idea', at };
  return knows ? { kind: 'steal', text: q.a, at } : { kind: 'skip', at };
}

export const auctionRules: GameRules<AuctionState, AuctionMove, AuctionOptions> = {
  id: 'auction',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => waiting(s)[0] ?? null,
  canMove,
  turnKey: (s) => atOf(s),
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

/** Hide other players' steal answers until they are scored. */
export function redactAuction(s: AuctionState, seat: Seat | null, over: boolean): AuctionState {
  if (over) return s;
  return { ...s, steals: s.steals.map((t, i) => (i === seat ? t : null)) };
}

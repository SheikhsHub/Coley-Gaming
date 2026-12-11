/**
 * Bluff Master, 2–4 players.
 *
 * A true fact appears with a blank. Everyone secretly writes a fake answer
 * that sounds real. The fakes are shuffled with the real answer and the
 * house's fakes, and everyone secretly votes for the one they think is true.
 * - Picking the real answer scores the fact's 200, 400 or 600.
 * - Each player your fake fools pays you half that.
 * - Falling for a house fake costs half.
 * - Writing the real answer by accident scores it outright; that player sits out the vote.
 * The last fact is worth double. Highest score after the last fact wins; a tie is shared.
 *
 * Fakes and votes stay hidden until the reveal (see the registry).
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { cryptoRng, randomInt, shuffle } from '../../engine/rng';
import { closeEnough, norm } from '../answers';
import { PROMPTS } from './prompts';

export const ROUND_OPTIONS = [5, 8] as const;
export const LEVELS = ['all', 'easier', 'harder'] as const;
export type BluffLevel = (typeof LEVELS)[number];
export const MAX_FAKE = 60;
/** Option owners: a seat number, or one of these. */
export const TRUTH = -1;
export const HOUSE = -2;

export interface BluffOptions {
  rounds?: number;
  level?: BluffLevel;
}

export interface BluffReveal {
  prompt: number;
  choices: string[];
  owners: number[][];
  votes: (number | null)[];
  knew: boolean[];
  gains: number[];
  double: boolean;
}

export interface BluffState {
  players: number;
  level: BluffLevel;
  deck: number[];
  total: number;
  idx: number;
  phase: 'write' | 'vote';
  /** Each seat's fake; other seats' fakes are hidden online. */
  fakes: (string | null)[];
  /** Wrote the real answer this round. */
  knew: boolean[];
  /** The shuffled answers to vote on, once writing is over. */
  choices: string[];
  /** Who wrote each choice. Online, a seat sees only its own. */
  owners: number[][];
  votes: (number | null)[];
  /** Seats done with the current phase. */
  order: Seat[];
  scores: number[];
  last: BluffReveal | null;
  result: GameStatus;
}

export type BluffMove = { kind: 'fake'; text: string; at?: string } | { kind: 'vote'; pick: number; at?: string };

export const promptOf = (s: Pick<BluffState, 'deck' | 'idx'>) => PROMPTS[s.deck[s.idx]!]!;
export const isDouble = (s: Pick<BluffState, 'idx' | 'total'>) => s.idx === s.total - 1;
export const valueOf = (s: Pick<BluffState, 'deck' | 'idx' | 'total'>) => promptOf(s).v * (isDouble(s) ? 2 : 1);
/** Which round and phase a move was made for, so a late one is refused. */
export const atOf = (s: Pick<BluffState, 'idx' | 'phase'>) => `${s.idx}:${s.phase}`;

const inLevel = (level: BluffLevel, v: number) => level === 'all' || (level === 'easier' ? v <= 400 : v >= 400);

export function createState(players: number, options: BluffOptions, rng: Rng): BluffState {
  if (players < 2 || players > 4) throw new Error('Bluff Master needs 2–4 players');
  const total = ROUND_OPTIONS.includes(options.rounds as (typeof ROUND_OPTIONS)[number]) ? options.rounds! : 5;
  const level: BluffLevel = LEVELS.includes(options.level as BluffLevel) ? options.level! : 'all';
  const ids = PROMPTS.flatMap((p, i) => (inLevel(level, p.v) ? [i] : []));
  const seats = Array.from({ length: players }, () => 0);
  return {
    players,
    level,
    deck: shuffle(ids, rng).slice(0, total),
    total,
    idx: 0,
    phase: 'write',
    fakes: seats.map(() => null),
    knew: seats.map(() => false),
    choices: [],
    owners: [],
    votes: seats.map(() => null),
    order: [],
    scores: seats.map(() => 0),
    last: null,
    result: { kind: 'playing' },
  };
}

/** The real answer, or its part before a comma or bracket, typed close enough. */
export function isTruth(text: string, answer: string): boolean {
  const g = norm(text);
  if (!g) return false;
  const forms = [answer, answer.split(/[,(]/)[0]!].map(norm).filter(Boolean);
  // Typos are forgiven in words, never in numbers: 4 minutes is not 40 minutes.
  const digits = (t: string) => t.match(/\d+/g)?.join(' ') ?? '';
  return forms.some((f) => digits(g) === digits(f) && closeEnough(g, f));
}

const seatsOf = (s: BluffState) => Array.from({ length: s.players }, (_, i) => i);
const voters = (s: BluffState) => seatsOf(s).filter((i) => !s.knew[i]);
const waiting = (s: BluffState) => (s.phase === 'write' ? seatsOf(s) : voters(s)).filter((i) => !s.order.includes(i));

/** A seat's own choice, which it may not vote for. */
export const ownChoice = (s: Pick<BluffState, 'owners'>, seat: Seat) => s.owners.findIndex((o) => o.includes(seat));

function startVote(s: BluffState, rng: Rng, events: GameEvent[]): BluffState {
  const p = promptOf(s);
  const houseCount = p.v === 200 ? 1 : 2;
  const entries: { text: string; owner: number }[] = [{ text: p.a, owner: TRUTH }, ...p.fakes.slice(0, houseCount).map((t) => ({ text: t, owner: HOUSE }))];
  s.fakes.forEach((f, i) => {
    if (f && !s.knew[i]) entries.push({ text: f, owner: i });
  });
  // The same answer written twice is one choice with two owners.
  const merged: { text: string; owners: number[] }[] = [];
  for (const e of entries) {
    const same = merged.find((m) => norm(m.text) === norm(e.text));
    if (same) same.owners.push(e.owner);
    else merged.push({ text: e.text, owners: [e.owner] });
  }
  const order = shuffle(merged, rng);
  events.push({ kind: 'voting' });
  const next = { ...s, phase: 'vote' as const, choices: order.map((m) => m.text), owners: order.map((m) => m.owners), order: [] as Seat[] };
  return voters(next).length === 0 ? reveal(next, events) : next;
}

function reveal(s: BluffState, events: GameEvent[]): BluffState {
  const v = valueOf(s);
  const half = v / 2;
  const gains = s.scores.map(() => 0);
  seatsOf(s).forEach((i) => {
    if (s.knew[i]) gains[i] = gains[i]! + v;
    const pick = s.votes[i];
    if (pick === null || pick === undefined) return;
    const owners = s.owners[pick] ?? [];
    if (owners.includes(TRUTH)) gains[i] = gains[i]! + v;
    if (owners.includes(HOUSE)) gains[i] = gains[i]! - half;
    for (const o of owners) if (o >= 0 && o !== i) gains[o] = gains[o]! + half;
  });
  const scores = s.scores.map((n, i) => n + gains[i]!);
  const last: BluffReveal = { prompt: s.deck[s.idx]!, choices: s.choices, owners: s.owners, votes: [...s.votes], knew: [...s.knew], gains, double: isDouble(s) };
  events.push({ kind: 'reveal' });
  const base: BluffState = {
    ...s,
    scores,
    last,
    phase: 'write',
    fakes: s.fakes.map(() => null),
    knew: s.knew.map(() => false),
    choices: [],
    owners: [],
    votes: s.votes.map(() => null),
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

export function canMove(s: BluffState, seat: Seat): boolean {
  return s.result.kind === 'playing' && waiting(s).includes(seat);
}

export function legalMoves(s: BluffState, seat: Seat): BluffMove[] {
  if (!canMove(s, seat)) return [];
  if (s.phase === 'write') return borrowed(s).slice(0, 3).map((text) => ({ kind: 'fake' as const, text }));
  const own = ownChoice(s, seat);
  return s.choices.flatMap((_, i) => (i === own ? [] : [{ kind: 'vote' as const, pick: i }]));
}

export function applyMove(state: BluffState, seat: Seat, move: BluffMove, rng: Rng): Transition<BluffState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (move?.at !== undefined && move.at !== atOf(state)) throw new Error('Too late, the round moved on.');
  if (!canMove(state, seat)) throw new Error('You already locked in.');
  const events: GameEvent[] = [{ kind: 'locked', seat }];
  if (state.phase === 'write') {
    if (move?.kind !== 'fake' || typeof move.text !== 'string') throw new Error('Write a fake answer.');
    const text = move.text.replace(/\s+/g, ' ').trim().slice(0, MAX_FAKE);
    if (!norm(text)) throw new Error('Write a fake answer.');
    const knew = isTruth(text, promptOf(state).a);
    const s: BluffState = {
      ...state,
      fakes: state.fakes.map((f, i) => (i === seat ? text : f)),
      knew: state.knew.map((k, i) => (i === seat ? knew : k)),
      order: [...state.order, seat],
    };
    return { state: waiting(s).length === 0 ? startVote(s, rng, events) : s, events };
  }
  if (move?.kind !== 'vote' || !Number.isInteger(move.pick) || move.pick < 0 || move.pick >= state.choices.length) throw new Error('Pick an answer.');
  if (move.pick === ownChoice(state, seat)) throw new Error('You can’t vote for your own fake.');
  const s: BluffState = { ...state, votes: state.votes.map((p, i) => (i === seat ? move.pick : p)), order: [...state.order, seat] };
  return { state: waiting(s).length === 0 ? reveal(s, events) : s, events };
}

/** Time is up: writing ends with the fakes that are in; voting ends with the votes that are in. */
export function onTimeout(state: BluffState): Transition<BluffState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: state.phase === 'write' ? startVote(state, cryptoRng(), events) : reveal(state, events), events };
}

/** Real answers to other facts in the same category: believable fakes. */
function borrowed(s: BluffState): string[] {
  const p = promptOf(s);
  const pool = PROMPTS.filter((q) => q !== p && !isTruth(q.a, p.a));
  const same = pool.filter((q) => q.cat === p.cat);
  return (same.length ? same : pool).map((q) => q.a.slice(0, MAX_FAKE));
}

/** The computer borrows a real answer from another fact as its fake, and sometimes spots the truth. */
export function chooseMove(s: BluffState, seat: Seat, level: AiLevel, rng: Rng): BluffMove {
  if (s.phase === 'write') {
    const pool = borrowed(s);
    return { kind: 'fake', text: pool[randomInt(rng, pool.length)]!, at: atOf(s) };
  }
  const moves = legalMoves(s, seat) as { kind: 'vote'; pick: number }[];
  const truth = moves.find((m) => s.owners[m.pick]?.includes(TRUTH));
  const odds = level === 'simple' ? 0.35 : 0.6;
  const m = truth && rng() < odds ? truth : moves[randomInt(rng, moves.length)]!;
  return { ...m, at: atOf(s) };
}

export const bluffRules: GameRules<BluffState, BluffMove, BluffOptions> = {
  id: 'bluff',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? (waiting(s)[0] ?? null) : null),
  canMove,
  turnKey: (s) => atOf(s),
  legalMoves,
  applyMove,
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

/** Hide other players' fakes, who wrote what, and votes until the reveal. */
export function redactBluff(s: BluffState, seat: Seat | null, over: boolean): BluffState {
  if (over) return s;
  return {
    ...s,
    fakes: s.fakes.map((f, i) => (i === seat ? f : null)),
    owners: s.owners.map((o) => o.filter((x) => x === seat)),
    votes: s.votes.map((v, i) => (i === seat ? v : null)),
  };
}

/**
 * Clock Clash, 2–4 players. A chess clock for trivia.
 *
 * Every player starts each round with the same time bank. Only the player on
 * the clock answers; everyone sees the card and four choices.
 * - Right: one point, and the clock passes to the next player still in.
 * - Wrong: three seconds off your bank, and a new card. Still your turn.
 * - Your bank hits zero: you are out of the round.
 * The last player standing wins the round. Each round is one pack. Most round
 * wins takes the match; a tie goes to total right answers.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, MoveContext, Rng, Seat, Transition } from '../../engine/types';
import { cryptoRng, shuffle } from '../../engine/rng';
import { norm } from '../answers';
import { PACKS, PACK_IDS, PICTURE_IDS, WORD_IDS, type Card, type PackId } from './packs';

export const ROUND_OPTIONS = [3, 5] as const;
export const CLOCK_OPTIONS = [30, 60] as const;
export type PackChoice = 'mixed' | 'mixed-words' | 'mixed-pictures' | PackId;
export const PACK_CHOICES: readonly PackChoice[] = ['mixed', 'mixed-words', 'mixed-pictures', ...PACK_IDS];
export const WRONG_MS = 3000;

export interface ClockOptions {
  rounds?: number;
  clock?: number;
  pack?: PackChoice;
}

export interface RoundResult {
  round: number;
  pack: PackId;
  winner: Seat;
  right: number[];
}

export interface Flash {
  seat: Seat;
  ok: boolean;
  q: string;
  answer: string;
}

export interface ClockState {
  players: number;
  total: number;
  clockMs: number;
  /** One pack per round. */
  packs: PackId[];
  round: number;
  deck: number[];
  pos: number;
  /** Choices for the current card; `correct` indexes the right one. */
  choices: string[];
  correct: number;
  turn: Seat;
  clocks: number[];
  alive: boolean[];
  roundWins: number[];
  right: number[];
  roundRight: number[];
  flash: Flash | null;
  last: RoundResult | null;
  result: GameStatus;
}

/** `at` names the card the tap was for, so a late tap never lands on the next card. */
export type ClockMove = { kind: 'pick'; choice: number; at?: string };

export const atOf = (s: Pick<ClockState, 'round' | 'pos'>) => `${s.round}:${s.pos}`;
export const packOf = (s: Pick<ClockState, 'packs' | 'round'>) => PACKS[s.packs[s.round]!];
export const cardOf = (s: ClockState): Card => packOf(s).cards[s.deck[s.pos % s.deck.length]!]!;

/** Four choices: the answer plus three wrong ones that are not also right. */
export function choicesFor(card: Card, pool: Card[], rng: Rng): { choices: string[]; correct: number } {
  const right = new Set([card.a, ...card.alt].map(norm));
  const taken = new Set<string>(right);
  const wrong: string[] = [];
  const add = (w: string) => {
    const k = norm(w);
    if (!k || taken.has(k) || wrong.length >= 3) return;
    taken.add(k);
    wrong.push(w);
  };
  for (const w of shuffle(card.wrong ?? [], rng)) add(w);
  // Same kind first (elements with elements, units with units), then anything in the pack.
  const kin = pool.filter((c) => c !== card && c.hint === card.hint);
  for (const c of shuffle(kin, rng)) add(c.a);
  for (const c of shuffle(pool, rng)) add(c.a);
  const choices = shuffle([card.a, ...wrong], rng);
  return { choices, correct: choices.indexOf(card.a) };
}

function deal(s: ClockState, rng: Rng): ClockState {
  const pack = packOf(s);
  const { choices, correct } = choicesFor(cardOf(s), pack.cards, rng);
  return { ...s, choices, correct };
}

function startRound(s: ClockState, round: number, rng: Rng): ClockState {
  const pack = PACKS[s.packs[round]!];
  const seats = Array.from({ length: s.players }, (_, i) => i);
  return deal(
    {
      ...s,
      round,
      deck: shuffle(pack.cards.map((_, i) => i), rng),
      pos: 0,
      turn: round % s.players,
      clocks: seats.map(() => s.clockMs),
      alive: seats.map(() => true),
      roundRight: seats.map(() => 0),
    },
    rng,
  );
}

export function createState(players: number, options: ClockOptions, rng: Rng): ClockState {
  if (players < 2 || players > 4) throw new Error('Clock Clash needs 2–4 players');
  const total = (ROUND_OPTIONS as readonly number[]).includes(options.rounds ?? 0) ? options.rounds! : 3;
  const clockMs = ((CLOCK_OPTIONS as readonly number[]).includes(options.clock ?? 0) ? options.clock! : 30) * 1000;
  const choice: PackChoice = PACK_CHOICES.includes(options.pack as PackChoice) ? options.pack! : 'mixed';
  const pool: readonly PackId[] = choice === 'mixed' ? PACK_IDS : choice === 'mixed-words' ? WORD_IDS : choice === 'mixed-pictures' ? PICTURE_IDS : [choice];
  const order = shuffle([...pool], rng);
  const packs = Array.from({ length: total }, (_, i) => order[i % order.length]!);
  const seats = Array.from({ length: players }, (_, i) => i);
  const blank: ClockState = {
    players, total, clockMs, packs, round: 0, deck: [], pos: 0, choices: [], correct: 0, turn: 0,
    clocks: [], alive: [], roundWins: seats.map(() => 0), right: seats.map(() => 0), roundRight: [], flash: null, last: null, result: { kind: 'playing' },
  };
  return startRound(blank, 0, rng);
}

function nextAlive(s: ClockState, from: Seat): Seat {
  for (let k = 1; k <= s.players; k++) {
    const i = (from + k) % s.players;
    if (s.alive[i]) return i;
  }
  return from;
}

/** One player left: they take the round. Start the next one, or end the match. */
function settle(s: ClockState, rng: Rng, events: GameEvent[]): ClockState {
  const left = s.alive.flatMap((a, i) => (a ? [i] : []));
  if (left.length > 1) return s;
  const winner = left[0]!;
  const roundWins = s.roundWins.map((n, i) => (i === winner ? n + 1 : n));
  const last: RoundResult = { round: s.round, pack: s.packs[s.round]!, winner, right: s.roundRight };
  events.push({ kind: 'round', seat: winner, round: s.round });
  const done = { ...s, roundWins, last };
  if (s.round + 1 < s.total) return startRound(done, s.round + 1, rng);
  const best = Math.max(...roundWins);
  let top = roundWins.flatMap((n, i) => (n === best ? [i] : []));
  const most = Math.max(...top.map((i) => s.right[i]!));
  top = top.filter((i) => s.right[i] === most);
  events.push({ kind: 'win', winners: top });
  return { ...done, result: { kind: 'won', winners: top } };
}

function knockOut(s: ClockState, seat: Seat, rng: Rng, events: GameEvent[]): ClockState {
  events.push({ kind: 'out', seat });
  const out = { ...s, clocks: s.clocks.map((c, i) => (i === seat ? 0 : c)), alive: s.alive.map((a, i) => (i === seat ? false : a)) };
  const settled = settle(out, rng, events);
  if (settled !== out) return settled;
  return deal({ ...out, pos: out.pos + 1, turn: nextAlive(out, seat) }, rng);
}

export function legalMoves(s: ClockState, seat: Seat): ClockMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  return s.choices.map((_, choice) => ({ kind: 'pick', choice, at: atOf(s) }));
}

export function applyMove(state: ClockState, seat: Seat, move: ClockMove, rng: Rng, ctx?: MoveContext): Transition<ClockState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('Not your clock.');
  if (move?.kind !== 'pick' || !Number.isInteger(move.choice) || move.choice < 0 || move.choice >= state.choices.length) throw new Error('Pick an answer.');
  if (move.at !== undefined && move.at !== atOf(state)) throw new Error('Too late: that card has moved on.');
  // A computer's turn is untimed, so it pays for thinking time here.
  const left = ctx?.remainingMs ?? state.clocks[seat]! - (1500 + Math.floor(rng() * 3000));
  const ok = move.choice === state.correct;
  const card = cardOf(state);
  const events: GameEvent[] = [{ kind: ok ? 'right' : 'wrong', seat }];
  const flash: Flash = { seat, ok, q: card.q, answer: card.a };
  const bank = Math.max(0, left - (ok ? 0 : WRONG_MS));
  let s: ClockState = { ...state, flash, clocks: state.clocks.map((c, i) => (i === seat ? bank : c)) };
  if (ok) s = { ...s, right: s.right.map((n, i) => (i === seat ? n + 1 : n)), roundRight: s.roundRight.map((n, i) => (i === seat ? n + 1 : n)) };
  if (bank <= 0) return { state: knockOut(s, seat, rng, events), events };
  return { state: deal({ ...s, pos: s.pos + 1, turn: ok ? nextAlive(s, seat) : seat }, rng), events };
}

/** The bank ran out mid-card. */
export function onTimeout(state: ClockState, seat: Seat): Transition<ClockState> {
  if (state.result.kind !== 'playing' || seat !== state.turn) return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: knockOut({ ...state, flash: null }, seat, cryptoRng(), events), events };
}

/** The computer knows most of them, and the challenging one more. */
export function chooseMove(s: ClockState, _seat: Seat, level: AiLevel, rng: Rng): ClockMove {
  const odds = level === 'simple' ? 0.6 : 0.82;
  if (rng() < odds) return { kind: 'pick', choice: s.correct, at: atOf(s) };
  const wrong = s.choices.map((_, i) => i).filter((i) => i !== s.correct);
  return { kind: 'pick', choice: wrong[Math.floor(rng() * wrong.length)] ?? s.correct, at: atOf(s) };
}

export const clockRules: GameRules<ClockState, ClockMove, ClockOptions> = {
  id: 'clockclash',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  // A fresh clock (from the player's bank) for every card.
  turnKey: (s) => `${atOf(s)}:${s.turn}`,
  turnMs: (s) => s.clocks[s.turn] ?? 0,
  legalMoves,
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

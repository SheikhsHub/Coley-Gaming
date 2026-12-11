/**
 * Bingo, 75-ball, 2–4 players, one card each.
 *
 * Each card is 5×5 under B I N G O: B holds 1–15, I 16–30, N 31–45 (with a
 * free centre square), G 46–60 and O 61–75. Players take turns as the caller:
 * on your turn, tap Call and a ball is drawn at random. Every card is daubed
 * automatically, so nobody misses a number. The first card to complete the
 * pattern wins; two cards finishing on the same ball share the win.
 *
 * Patterns: a line (any row, column or diagonal), the four corners, or the
 * full card. Nothing is hidden: the balls are drawn when called.
 */
import type { GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { cryptoRng, randomInt, shuffle } from '../../engine/rng';

export type BingoPattern = 'line' | 'corners' | 'full';
export const PATTERNS: BingoPattern[] = ['line', 'corners', 'full'];
export const LETTERS = 'BINGO';
/** The free centre square is stored as 0. */
export const FREE = 0;

export interface BingoOptions {
  pattern?: BingoPattern;
}

export interface BingoState {
  players: number;
  pattern: BingoPattern;
  /** Row-major 5×5 cards, 25 numbers each. */
  cards: number[][];
  called: number[];
  turn: Seat;
  result: GameStatus;
}

export type BingoMove = { kind: 'call' };

export const letterOf = (n: number) => LETTERS[Math.floor((n - 1) / 15)]!;

export function makeCard(rng: Rng): number[] {
  const columns = Array.from({ length: 5 }, (_, c) => shuffle(Array.from({ length: 15 }, (_, i) => c * 15 + i + 1), rng).slice(0, 5));
  const card = Array.from({ length: 25 }, (_, i) => columns[i % 5]![Math.floor(i / 5)]!);
  card[12] = FREE;
  return card;
}

const LINES: number[][] = [
  ...Array.from({ length: 5 }, (_, r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c)),
  ...Array.from({ length: 5 }, (_, c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c)),
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];
const SHAPES: Record<BingoPattern, number[][]> = {
  line: LINES,
  corners: [[0, 4, 20, 24]],
  full: [Array.from({ length: 25 }, (_, i) => i)],
};

export const isMarked = (called: readonly number[], n: number) => n === FREE || called.includes(n);

/** Fewest squares this card still needs for the pattern (0 = bingo). */
export function needs(card: readonly number[], called: readonly number[], pattern: BingoPattern): number {
  return Math.min(...SHAPES[pattern].map((shape) => shape.filter((i) => !isMarked(called, card[i]!)).length));
}

/** The squares of a completed shape, for highlighting. */
export function winningSquares(card: readonly number[], called: readonly number[], pattern: BingoPattern): number[] {
  return SHAPES[pattern].find((shape) => shape.every((i) => isMarked(called, card[i]!))) ?? [];
}

export function createState(players: number, options: BingoOptions, rng: Rng): BingoState {
  if (players < 2 || players > 4) throw new Error('Bingo needs 2–4 players');
  const pattern = PATTERNS.includes(options.pattern as BingoPattern) ? options.pattern! : 'line';
  return { players, pattern, cards: Array.from({ length: players }, () => makeCard(rng)), called: [], turn: 0, result: { kind: 'playing' } };
}

export function legalMoves(s: BingoState, seat: Seat): BingoMove[] {
  return s.result.kind === 'playing' && seat === s.turn && s.called.length < 75 ? [{ kind: 'call' }] : [];
}

export function applyMove(s: BingoState, seat: Seat, move: BingoMove, rng: Rng): Transition<BingoState> {
  if (s.result.kind !== 'playing') throw new Error('game over');
  if (seat !== s.turn) throw new Error('not your turn');
  if (move?.kind !== 'call' || s.called.length >= 75) throw new Error('Tap Call to draw a ball.');
  const left = Array.from({ length: 75 }, (_, i) => i + 1).filter((n) => !s.called.includes(n));
  const ball = left[randomInt(rng, left.length)]!;
  const called = [...s.called, ball];
  const events: GameEvent[] = [{ kind: 'call', seat, ball }];
  const winners = s.cards.flatMap((card, i) => (needs(card, called, s.pattern) === 0 ? [i] : []));
  if (winners.length) {
    events.push({ kind: 'win', winners });
    return { state: { ...s, called, result: { kind: 'won', winners } }, events };
  }
  return { state: { ...s, called, turn: (seat + 1) % s.players }, events };
}

/** Time ran out: the ball is called for you, so the game never stalls. */
export function onTimeout(s: BingoState, seat: Seat): Transition<BingoState> {
  if (seat !== s.turn || s.result.kind !== 'playing') return { state: s, events: [] };
  // onTimeout gets no random source; the draw must still be unpredictable.
  return applyMove(s, seat, { kind: 'call' }, cryptoRng());
}

export const bingoRules: GameRules<BingoState, BingoMove, BingoOptions> = {
  id: 'bingo',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves,
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove: () => ({ kind: 'call' }),
};

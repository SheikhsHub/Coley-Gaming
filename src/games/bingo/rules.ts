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
 *
 * Mark it yourself: cards are not daubed for you and nobody wins automatically.
 * Tap the called numbers on your own card and race to call "Bingo!" first. A
 * false Bingo locks you out of calling it again until the next ball.
 */
import type { GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { cryptoRng, randomInt, shuffle } from '../../engine/rng';

export type BingoPattern = 'line' | 'corners' | 'full';
export const PATTERNS: BingoPattern[] = ['line', 'corners', 'full'];
export type Daub = 'auto' | 'self';
export const DAUBS: Daub[] = ['auto', 'self'];
export const LETTERS = 'BINGO';
/** The free centre square is stored as 0. */
export const FREE = 0;

export interface BingoOptions {
  pattern?: BingoPattern;
  daub?: Daub;
}

export interface BingoState {
  players: number;
  pattern: BingoPattern;
  /** Row-major 5×5 cards, 25 numbers each. */
  cards: number[][];
  called: number[];
  turn: Seat;
  daub: Daub;
  /** Balls called when each seat last called a false Bingo (locked out until the next ball). */
  falseAt: (number | null)[];
  result: GameStatus;
}

/** `at` is how many balls had been called, so a double tap can't call two. */
export type BingoMove = { kind: 'call'; at?: number } | { kind: 'bingo' };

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
  const daub = DAUBS.includes(options.daub as Daub) ? options.daub! : 'auto';
  return { players, pattern, cards: Array.from({ length: players }, () => makeCard(rng)), called: [], turn: 0, daub, falseAt: Array.from({ length: players }, () => null), result: { kind: 'playing' } };
}

/** May this seat call "Bingo!" right now? */
export const canClaim = (s: BingoState, seat: Seat) => s.daub === 'self' && s.result.kind === 'playing' && s.falseAt[seat] !== s.called.length;

/** The caller calls; when marking it yourself, anyone may call Bingo at any time. */
export function canMove(s: BingoState, seat: Seat): boolean {
  return s.result.kind === 'playing' && (seat === s.turn || (s.daub === 'self' && seat >= 0 && seat < s.players));
}

export function legalMoves(s: BingoState, seat: Seat): BingoMove[] {
  if (s.result.kind !== 'playing') return [];
  const moves: BingoMove[] = seat === s.turn && s.called.length < 75 ? [{ kind: 'call' }] : [];
  if (canClaim(s, seat) && needs(s.cards[seat]!, s.called, s.pattern) === 0) moves.unshift({ kind: 'bingo' });
  return moves;
}

export function applyMove(s: BingoState, seat: Seat, move: BingoMove, rng: Rng): Transition<BingoState> {
  if (s.result.kind !== 'playing') throw new Error('game over');
  if (move?.kind === 'bingo') {
    if (!canClaim(s, seat)) throw new Error(s.daub === 'self' ? 'Wait for the next ball before calling Bingo again.' : 'Cards are checked for you.');
    if (needs(s.cards[seat]!, s.called, s.pattern) === 0) {
      return { state: { ...s, result: { kind: 'won', winners: [seat] } }, events: [{ kind: 'bingo', seat }, { kind: 'win', winners: [seat] }] };
    }
    return { state: { ...s, falseAt: s.falseAt.map((f, i) => (i === seat ? s.called.length : f)) }, events: [{ kind: 'false-bingo', seat }] };
  }
  if (seat !== s.turn) throw new Error('not your turn');
  if (move?.kind !== 'call' || s.called.length >= 75) throw new Error('Tap Call to draw a ball.');
  if (move.at !== undefined && move.at !== s.called.length) throw new Error('That ball was already called.');
  const left = Array.from({ length: 75 }, (_, i) => i + 1).filter((n) => !s.called.includes(n));
  const ball = left[randomInt(rng, left.length)]!;
  const called = [...s.called, ball];
  const events: GameEvent[] = [{ kind: 'call', seat, ball }];
  const winners = s.daub === 'self' ? [] : s.cards.flatMap((card, i) => (needs(card, called, s.pattern) === 0 ? [i] : []));
  if (winners.length) {
    events.push({ kind: 'win', winners });
    return { state: { ...s, called, result: { kind: 'won', winners } }, events };
  }
  return { state: { ...s, called, turn: (seat + 1) % s.players }, events };
}

/** Time ran out: the ball is called for you, so the game never stalls. */
export function onTimeout(s: BingoState, seat: Seat): Transition<BingoState> {
  if (seat !== s.turn || s.result.kind !== 'playing') return { state: s, events: [] };
  if (s.called.length >= 75) {
    // Every ball is out and nobody called it: every finished card shares the win.
    const winners = s.cards.flatMap((card, i) => (needs(card, s.called, s.pattern) === 0 ? [i] : []));
    return { state: { ...s, result: { kind: 'won', winners } }, events: [{ kind: 'win', winners }] };
  }
  // onTimeout gets no random source; the draw must still be unpredictable.
  return applyMove(s, seat, { kind: 'call' }, cryptoRng());
}

export const bingoRules: GameRules<BingoState, BingoMove, BingoOptions> = {
  id: 'bingo',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  canMove,
  // Marks and Bingo calls don't restart the caller's clock.
  turnKey: (s) => `${s.called.length}`,
  legalMoves,
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove: (s, seat) => (canClaim(s, seat) && needs(s.cards[seat]!, s.called, s.pattern) === 0 ? { kind: 'bingo' } : { kind: 'call', at: s.called.length }),
};

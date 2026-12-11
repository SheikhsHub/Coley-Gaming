/**
 * Balloon Pop (a Hangman-style word game), 2–4 players taking turns on one shared word.
 *
 * A word is picked from a category (the category is shown). On your turn,
 * call a letter or try to solve:
 * - Letter in the word: 1 point per time it appears, and you go again.
 * - Letter not in the word: a miss pops a balloon and the turn passes.
 * - Whoever reveals the last letter gets a 3-point bonus.
 * - Solve correctly: 5 points, plus 1 per letter still hidden. Wrong: a miss.
 * Six misses and the round ends with no bonus. Play the chosen number of
 * words; most points wins (ties share the win).
 *
 * The word is hidden information until its round ends (see the registry).
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt } from '../../engine/rng';
import { ALL_WORDS, WORD_CATEGORIES } from './words';

export const MAX_MISSES = 6;
import { HANGMAN_ROUNDS as ROUND_OPTIONS } from '../options';
export { ROUND_OPTIONS };
export const HIDDEN = '_';
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export interface HangmanOptions {
  rounds?: number;
}

export interface HangmanState {
  players: number;
  rounds: number;
  round: number;
  category: string;
  /** The secret word; letters not yet called are HIDDEN in a redacted copy. */
  word: string;
  guessed: string[];
  misses: number;
  scores: number[];
  turn: Seat;
  /** Words already used this game, so none repeats. */
  used: string[];
  lastRound: { word: string; solver: Seat | null; round: number } | null;
  result: GameStatus;
}

export type HangmanMove = { kind: 'letter'; letter: string } | { kind: 'solve'; word: string };

function pickWord(used: readonly string[], rng: Rng): { category: string; word: string } {
  const pool = Object.entries(WORD_CATEGORIES).flatMap(([category, words]) => words.filter((w) => !used.includes(w)).map((word) => ({ category, word })));
  return pool[randomInt(rng, pool.length)]!;
}

export const hiddenCount = (s: Pick<HangmanState, 'word' | 'guessed'>) => [...s.word].filter((c) => !s.guessed.includes(c)).length;

/** The word as everyone sees it: called letters shown, the rest blank. */
export const pattern = (s: Pick<HangmanState, 'word' | 'guessed'>) => [...s.word].map((c) => (s.guessed.includes(c) ? c : HIDDEN));

export function createState(players: number, options: HangmanOptions, rng: Rng): HangmanState {
  if (players < 2 || players > 4) throw new Error('Balloon Pop needs 2–4 players');
  const rounds = ROUND_OPTIONS.includes(options.rounds as (typeof ROUND_OPTIONS)[number]) ? options.rounds! : 3;
  const { category, word } = pickWord([], rng);
  return { players, rounds, round: 1, category, word, guessed: [], misses: 0, scores: Array(players).fill(0), turn: 0, used: [word], lastRound: null, result: { kind: 'playing' } };
}

function endRound(s: HangmanState, solver: Seat | null, events: GameEvent[], rng: Rng): HangmanState {
  const lastRound = { word: s.word, solver, round: s.round };
  events.push({ kind: 'round', seat: solver ?? undefined, word: s.word });
  if (s.round >= s.rounds) {
    const best = Math.max(...s.scores);
    const winners = s.scores.flatMap((n, i) => (n === best ? [i] : []));
    events.push({ kind: 'win', winners });
    return { ...s, lastRound, guessed: [...LETTERS], result: { kind: 'won', winners } };
  }
  const { category, word } = pickWord(s.used, rng);
  // Starting player rotates each word.
  return { ...s, lastRound, category, word, used: [...s.used, word], guessed: [], misses: 0, round: s.round + 1, turn: s.round % s.players };
}

export function legalMoves(s: HangmanState, seat: Seat): HangmanMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  return [...LETTERS].filter((l) => !s.guessed.includes(l)).map((letter) => ({ kind: 'letter', letter }));
}

const next = (s: HangmanState) => (s.turn + 1) % s.players;

export function applyMove(state: HangmanState, seat: Seat, move: HangmanMove, rng: Rng): Transition<HangmanState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  const events: GameEvent[] = [];
  if (move?.kind === 'letter') {
    const letter = String(move.letter).toUpperCase();
    if (!LETTERS.includes(letter) || letter.length !== 1) throw new Error('Pick a letter A to Z.');
    if (state.guessed.includes(letter)) throw new Error('That letter was already called.');
    const hits = [...state.word].filter((c) => c === letter).length;
    const guessed = [...state.guessed, letter];
    events.push({ kind: hits ? 'hit' : 'miss', seat, letter, count: hits });
    if (hits) {
      const scores = state.scores.map((n, i) => (i === seat ? n + hits : n));
      const s = { ...state, guessed, scores };
      if (hiddenCount(s) === 0) return { state: endRound({ ...s, scores: scores.map((n, i) => (i === seat ? n + 3 : n)) }, seat, events, rng), events };
      return { state: s, events };
    }
    const s = { ...state, guessed, misses: state.misses + 1 };
    return { state: s.misses >= MAX_MISSES ? endRound(s, null, events, rng) : { ...s, turn: next(s) }, events };
  }
  if (move?.kind === 'solve') {
    const guess = String(move.word ?? '').toUpperCase().replace(/[^A-Z]/g, '');
    if (!guess) throw new Error('Type the word to solve.');
    if (guess === state.word) {
      const bonus = 5 + hiddenCount(state);
      events.push({ kind: 'solved', seat, bonus });
      const scores = state.scores.map((n, i) => (i === seat ? n + bonus : n));
      return { state: endRound({ ...state, scores }, seat, events, rng), events };
    }
    // The wrong guess is not announced, so nobody learns from the solver's mistake beyond "wrong".
    events.push({ kind: 'wrong', seat });
    const s = { ...state, misses: state.misses + 1 };
    return { state: s.misses >= MAX_MISSES ? endRound(s, null, events, rng) : { ...s, turn: next(s) }, events };
  }
  throw new Error('Unknown move');
}

/** Time ran out: the turn passes, with no miss. */
export function onTimeout(state: HangmanState, seat: Seat): Transition<HangmanState> {
  if (seat !== state.turn || state.result.kind !== 'playing') return { state, events: [] };
  return { state: { ...state, turn: next(state) }, events: [] };
}

// ---------------------------------------------------------------------------
// Computer player. It sees only what everyone sees: the blanks, the called
// letters and the category list (never the secret word).

const FREQUENCY = 'EAIONRTSLCUDPMHGBFYWKVXZJQ';

export function candidates(s: HangmanState): string[] {
  const shown = pattern(s);
  const missed = s.guessed.filter((l) => !shown.includes(l));
  const words = WORD_CATEGORIES[s.category] ?? ALL_WORDS;
  return words.filter(
    (w) => w.length === shown.length && [...w].every((c, i) => (shown[i] === HIDDEN ? !s.guessed.includes(c) : c === shown[i])) && !missed.some((l) => w.includes(l)),
  );
}

export function chooseMove(s: HangmanState, seat: Seat, level: AiLevel, rng: Rng): HangmanMove {
  const open = legalMoves(s, seat).map((m) => (m as { letter: string }).letter);
  if (open.length === 0) throw new Error('no legal moves');
  if (level === 'simple') {
    // Mostly common letters, sometimes a wild pick.
    const common = FREQUENCY.split('').filter((l) => open.includes(l)).slice(0, 8);
    const from = rng() < 0.7 && common.length ? common : open;
    return { kind: 'letter', letter: from[randomInt(rng, from.length)]! };
  }
  const words = candidates(s);
  if (words.length === 1) return { kind: 'solve', word: words[0]! };
  if (words.length > 1) {
    const counts = open.map((l) => words.filter((w) => w.includes(l)).length);
    const best = Math.max(...counts);
    if (best > 0) {
      const top = open.filter((_, i) => counts[i] === best);
      return { kind: 'letter', letter: top[randomInt(rng, top.length)]! };
    }
  }
  const byFreq = FREQUENCY.split('').find((l) => open.includes(l)) ?? open[0]!;
  return { kind: 'letter', letter: byFreq };
}

export const hangmanRules: GameRules<HangmanState, HangmanMove, HangmanOptions> = {
  id: 'hangman',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves,
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

/** Everyone sees the word only as blanks and called letters until it is over. */
export function redactHangman(s: HangmanState, over: boolean): HangmanState {
  if (over || s.result.kind !== 'playing') return s;
  return { ...s, word: pattern(s).join(''), used: s.used.slice(0, -1) };
}


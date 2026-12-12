/**
 * Sketch It rules (brief §6.5). Pure functions: time is passed in as `now`
 * (ms), never read from a clock, so the same rules run on one screen, in a
 * remote room, and in tests.
 *
 * A game is a series of rounds. Each round one player draws a secret word and
 * the others guess. Guessers score by order of correct guesses (fastest
 * scores most); the drawer scores for every correct guesser.
 */
import type { Rng, Seat } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { ALIASES } from './words';

export const ROUND_MS = 60_000;
/** Points for the 1st, 2nd, 3rd correct guesser in a round. */
export const GUESS_POINTS = [10, 7, 5] as const;
/** Points the drawer gets for each correct guesser. */
export const DRAWER_POINTS = 4;
/** Each player draws this many times. */
export const TURNS_EACH = 2;

export type Phase = 'reveal' | 'drawing' | 'roundEnd' | 'over';

export interface Point {
  x: number;
  y: number;
}
export interface Stroke {
  colour: string;
  /** Brush width as a fraction of the canvas width. */
  width: number;
  points: Point[];
}

export interface SketchState {
  players: number;
  /** Words still to be drawn, next word first. */
  deck: string[];
  round: number;
  totalRounds: number;
  drawer: Seat;
  word: string;
  phase: Phase;
  /** Timer deadline while drawing; null when the timer is off. */
  endsAt: number | null;
  correct: { seat: Seat; at: number; points: number }[];
  scores: number[];
  /** Why the last round ended. */
  ended: 'all-guessed' | 'time' | 'gave-up' | null;
}

export function createGame(players: number, words: string[], rng: Rng, turnsEach = TURNS_EACH): SketchState {
  const unique = [...new Set(words.map((w) => w.trim()).filter(Boolean))];
  const totalRounds = players * turnsEach;
  if (unique.length < totalRounds) throw new Error(`Need at least ${totalRounds} words`);
  const deck = shuffle(unique, rng);
  return {
    players,
    deck: deck.slice(1),
    round: 1,
    totalRounds,
    drawer: 0,
    word: deck[0]!,
    phase: 'reveal',
    endsAt: null,
    correct: [],
    scores: Array(players).fill(0),
    ended: null,
  };
}

/** Lower case, letters and digits only, no "a", "an" or "the", so "The Walkman!" matches "walkman" and "cat in box" matches "cat in a box". */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\s+/g, '');
}

/** Same word, allowing a simple plural either way: kite/kites, box/boxes, ladybug/ladybugs, puppy/puppies. */
function samePlural(a: string, b: string): boolean {
  const forms = (w: string) => [w, w + 's', w + 'es', w.endsWith('y') ? w.slice(0, -1) + 'ies' : w];
  return forms(a).includes(b) || forms(b).includes(a);
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/** 'yes' counts; 'close' is one letter off (shown to the guesser as a nudge). */
export function checkGuess(guess: string, word: string): 'yes' | 'close' | 'no' {
  const g = normalize(guess);
  const w = normalize(word);
  if (!g) return 'no';
  if (samePlural(g, w)) return 'yes';
  if ((ALIASES[word.trim()] ?? []).some((a) => samePlural(g, normalize(a)))) return 'yes';
  // Allow one typo in longer words.
  const dist = editDistance(g, w);
  if (w.length >= 6 && dist === 1) return 'yes';
  if (dist <= 2 && w.length >= 4) return 'close';
  return 'no';
}

export function startDrawing(s: SketchState, now: number, roundMs: number | null = ROUND_MS): SketchState {
  if (s.phase !== 'reveal') return s;
  return { ...s, phase: 'drawing', endsAt: roundMs === null ? null : now + roundMs };
}

function guessers(s: SketchState): number {
  return s.players - 1;
}

function endRound(s: SketchState, why: NonNullable<SketchState['ended']>): SketchState {
  return { ...s, phase: 'roundEnd', endsAt: null, ended: why };
}

/**
 * Credits `seat` with a correct guess. Used directly on one screen (the drawer
 * taps who got it) and by `guess` for typed guesses.
 */
export function markCorrect(s: SketchState, seat: Seat, now: number): SketchState {
  if (s.phase !== 'drawing' || seat === s.drawer || seat < 0 || seat >= s.players) return s;
  if (s.correct.some((c) => c.seat === seat)) return s;
  const points = GUESS_POINTS[Math.min(s.correct.length, GUESS_POINTS.length - 1)]!;
  const scores = s.scores.slice();
  scores[seat]! += points;
  scores[s.drawer]! += DRAWER_POINTS;
  const next = { ...s, scores, correct: [...s.correct, { seat, at: now, points }] };
  return next.correct.length >= guessers(next) ? endRound(next, 'all-guessed') : next;
}

export function guess(s: SketchState, seat: Seat, text: string, now: number): { state: SketchState; result: 'yes' | 'close' | 'no' } {
  if (s.phase !== 'drawing' || seat === s.drawer) return { state: s, result: 'no' };
  const result = checkGuess(text, s.word);
  return { state: result === 'yes' ? markCorrect(s, seat, now) : s, result };
}

/** Ends the round when time is up. */
export function tick(s: SketchState, now: number): SketchState {
  if (s.phase === 'drawing' && s.endsAt !== null && now >= s.endsAt) return endRound(s, 'time');
  return s;
}

/** The drawer (or host) ends the round early, e.g. nobody can get it. */
export function giveUp(s: SketchState): SketchState {
  return s.phase === 'drawing' ? endRound(s, 'gave-up') : s;
}

export function nextRound(s: SketchState): SketchState {
  if (s.phase !== 'roundEnd') return s;
  if (s.round >= s.totalRounds) return { ...s, phase: 'over' };
  return {
    ...s,
    round: s.round + 1,
    drawer: (s.drawer + 1) % s.players,
    word: s.deck[0]!,
    deck: s.deck.slice(1),
    phase: 'reveal',
    correct: [],
    ended: null,
  };
}

/** Swap the word before drawing starts (once per round is the screen's choice). */
export function skipWord(s: SketchState): SketchState {
  if (s.phase !== 'reveal' || s.deck.length === 0) return s;
  return { ...s, word: s.deck[0]!, deck: [...s.deck.slice(1), s.word] };
}

export function winners(s: SketchState): Seat[] {
  const best = Math.max(...s.scores);
  return s.scores.flatMap((v, i) => (v === best ? [i] : []));
}

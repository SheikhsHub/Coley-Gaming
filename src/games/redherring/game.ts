/**
 * Red Herring, solo: sort sixteen words into four Links of four.
 *
 * - Pick four and commit. A true Link locks in. Anything else spends one of three
 *   Assumptions; the same wrong four twice costs nothing the second time.
 * - A Red Herring Bait (a tempting four that crosses two Links) still costs an
 *   Assumption, and says why it fooled you.
 * - Each game grants reveals by level: 1 in Apprentice, 2 in Tactician, and 3 in
 *   Grandmaster. Spend one on a word: if the word has two meanings its tile flips
 *   to show the second; if not, the reveal is simply used up.
 *
 * Pure: no React, no DOM. Progress storage lives in the screen.
 */
import type { Rng } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { RH_PUZZLES, type RhPuzzle, type RhTile } from './puzzles';

export const MAX_ASSUMPTIONS = 3;

export interface RhState {
  p: number;
  /** Words still on the board, in screen order. */
  order: string[];
  /** Link indices in the order they were solved (all four, once the game is over). */
  solved: number[];
  /** How many of the shown Links the player found; the rest were revealed at the end. */
  found: number;
  left: number;
  /** Words a reveal was spent on (flipped or not). */
  used: string[];
  /** Wrong fours already tried, as sorted keys. */
  tried: string[];
  status: 'playing' | 'won' | 'lost';
}

export type Verdict =
  | { kind: 'link'; link: number }
  | { kind: 'bait'; bait: number }
  | { kind: 'close' }
  | { kind: 'miss' }
  | { kind: 'repeat' };

export const puzzleOf = (s: Pick<RhState, 'p'>): RhPuzzle => RH_PUZZLES[s.p]!;
/** Display code for Double Take (DT-001) while preserving internal RH-001 storage keys. */
export const displayPuzzleId = (id: string): string => id.replace(/^RH-/, 'DT-');
const keyOf = (words: string[]) => [...words].sort().join('|');

export function start(p: number, rng: Rng): RhState {
  const puzzle = RH_PUZZLES[p]!;
  return { p, order: shuffle(puzzle.tiles.map((t) => t.w), rng), solved: [], found: 0, left: MAX_ASSUMPTIONS, used: [], tried: [], status: 'playing' };
}

export function reshuffle(s: RhState, rng: Rng): RhState {
  return { ...s, order: shuffle(s.order, rng) };
}

/** Commits four words. */
export function commit(s: RhState, words: string[]): { state: RhState; verdict: Verdict } {
  if (s.status !== 'playing') throw new Error('The puzzle is over.');
  const pick = new Set(words);
  if (pick.size !== 4 || words.some((w) => !s.order.includes(w))) throw new Error('Pick four words on the board.');
  const puzzle = puzzleOf(s);
  const link = puzzle.links.findIndex((l) => l.words.every((w) => pick.has(w)));
  if (link >= 0) {
    const solved = [...s.solved, link];
    const order = s.order.filter((w) => !pick.has(w));
    return { state: { ...s, solved, found: solved.length, order, status: order.length ? 'playing' : 'won' }, verdict: { kind: 'link', link } };
  }
  const key = keyOf(words);
  if (s.tried.includes(key)) return { state: s, verdict: { kind: 'repeat' } };
  const left = s.left - 1;
  const bait = puzzle.baits.findIndex((b) => b.words.every((w) => pick.has(w)));
  const close = puzzle.links.some((l, i) => !s.solved.includes(i) && l.words.filter((w) => pick.has(w)).length === 3);
  const verdict: Verdict = bait >= 0 ? { kind: 'bait', bait } : close ? { kind: 'close' } : { kind: 'miss' };
  let next: RhState = { ...s, left, tried: [...s.tried, key] };
  if (left <= 0) {
    // Out of Assumptions: the rest of the Links are shown.
    const rest = puzzle.links.map((_, i) => i).filter((i) => !s.solved.includes(i));
    next = { ...next, left: 0, solved: [...s.solved, ...rest], order: [], status: 'lost' };
  }
  return { state: next, verdict };
}

/** A word has two meanings when its tile carries a second one. */
export const secondMeaning = (t: RhTile): { text: string; glyph: string | null } | null => (t.s?.[1] ? { text: t.s[1], glyph: t.g?.[1] ?? null } : null);

/** Reveals unlock after the first Link (combo) is solved. */
export const revealsUnlocked = (solvedCount: number): boolean => solvedCount >= 1;
/** Reveals allowed per game by tier once unlocked: 1 Apprentice, 2 Tactician, 3 Grandmaster. */
export const revealsForLevel = (level: RhPuzzle['level']): number => level;
export const revealsLeftForLevel = (level: RhPuzzle['level'], spent: number, solvedCount = 1): number =>
  revealsUnlocked(solvedCount) ? Math.max(0, revealsForLevel(level) - spent) : 0;
export const revealsLeft = (s: Pick<RhState, 'p' | 'used' | 'found'>): number =>
  revealsLeftForLevel(puzzleOf(s).level, s.used.length, s.found);

/**
 * Spends one reveal on one word. Only that word's own tile ever changes: a word with two
 * meanings flips, any other stays as it is. Nothing else on the board is marked.
 */
export function reveal(s: RhState, word: string): { state: RhState; flipped: boolean } | null {
  if (s.status !== 'playing' || !revealsUnlocked(s.found) || revealsLeft(s) < 1 || !s.order.includes(word) || s.used.includes(word)) return null;
  const tile = puzzleOf(s).tiles.find((t) => t.w === word);
  return { state: { ...s, used: [...s.used, word] }, flipped: !!tile && !!secondMeaning(tile) };
}

/** Saved results: puzzle id to how it ended and Assumptions left. */
export type Progress = Record<string, { result: 'won' | 'lost'; left: number }>;

/** The first puzzle not yet played, in order; after all thirty, the first not yet won. */
export function nextPuzzle(progress: Progress, after = -1): number {
  const n = RH_PUZZLES.length;
  for (let k = 1; k <= n; k++) {
    const i = (after + k) % n;
    if (!progress[RH_PUZZLES[i]!.id]) return i;
  }
  for (let k = 1; k <= n; k++) {
    const i = (after + k) % n;
    if (progress[RH_PUZZLES[i]!.id]?.result !== 'won') return i;
  }
  return (after + 1) % n;
}

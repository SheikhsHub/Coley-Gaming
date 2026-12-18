/**
 * Sketch It rules (brief §6.5). Pure functions: time is passed in as `now`
 * (ms), never read from a clock, so the same rules run on one screen, in a
 * remote room, and in tests.
 *
 * A game is a series of rounds. Each round one player draws a secret word and
 * the others guess. The first correct guess ends the round: the guesser gets
 * 10, the drawer 5, and both get 5 more if it came in the first 30 seconds.
 * A 3-2-1 countdown runs before the clock starts.
 */
import type { Rng, Seat } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { ALIASES, normalize, promptKey, tierOf, uniquePrompts } from './words';

export { normalize } from './words';

export const ROUND_MS = 60_000;
/** The 3-2-1 before the clock starts (1.2s per beat); nobody draws or guesses during it. */
export const COUNTDOWN_MS = 3_600;
export const COUNTDOWN_STEP_MS = COUNTDOWN_MS / 3;
/** Points for the first (and only) correct guess. */
export const GUESS_POINTS = 10;
/** Points the drawer gets when someone guesses. */
export const DRAWER_POINTS = 5;
/** A guess this soon after the countdown earns both players a bonus. */
export const QUICK_MS = 30_000;
export const QUICK_BONUS = 5;
/** Points the drawer loses for swapping their word for another. */
export const SKIP_PENALTY = 5;
/** Each player draws this many times when no round count is chosen. */
export const TURNS_EACH = 2;
/** Round counts players can pick: 12 or 15 (10 kept for older saved rooms). */
export const ROUND_CHOICES = [10, 12, 15] as const;
/** Point Race mode: first player to reach 150 points wins. */
export const POINT_RACE_ID = 'race150';
export const POINT_RACE_TARGET = 150;
/** Older rooms saved before the target moved to 150 keep their 100-point race. */
export const LEGACY_RACE_ID = 'race100';
export const LEGACY_RACE_TARGET = 100;
export const POINT_RACE_MAX_ROUNDS = 60;
/** The default: 12 rounds for two players, 15 for more. */
export function defaultRounds(players: number): number {
  return players <= 2 ? 12 : 15;
}
/** Parses the lobby "Match length" setting into either a round count or Point Race target. */
export function parseSketchMatch(setting: string | undefined, players: number): { rounds?: number; targetScore?: number } {
  if (setting === POINT_RACE_ID) return { targetScore: POINT_RACE_TARGET };
  if (setting === LEGACY_RACE_ID) return { targetScore: LEGACY_RACE_TARGET };
  const n = Number(setting);
  if ((ROUND_CHOICES as readonly number[]).includes(n)) return { rounds: n };
  return { rounds: defaultRounds(players) };
}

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
  /** Issued prompt keys, oldest first. Optional for rooms saved by an older build. */
  promptHistory?: string[];
  round: number;
  totalRounds: number;
  /** When set (Point Race), the match ends as soon as any player reaches this score. */
  targetScore?: number;
  drawer: Seat;
  word: string;
  phase: Phase;
  /** Timer deadline while drawing; null when the timer is off. */
  endsAt: number | null;
  /** The correct guess, if any. `drawer` is what the drawer earned for it; `quick` marks the early bonus. */
  correct: { seat: Seat; at: number; points: number; drawer?: number; quick?: boolean }[];
  /** When drawing may begin: the end of the 3-2-1. Missing in rooms saved by an older build. */
  startedAt?: number | null;
  scores: number[];
  /** Why the last round ended. */
  ended: 'first-guess' | 'all-guessed' | 'time' | 'gave-up' | null;
  /** Rounds in a row nobody got. Two in a row eases the words off until someone gets one. */
  misses?: number;
}

/** The difficulty a round aims for: easy in the first third, medium in the middle, hard at the end, one step easier after two misses. */
export function targetTier(round: number, totalRounds: number, misses = 0): 1 | 2 | 3 {
  const part = round / Math.max(1, totalRounds);
  const base = part <= 1 / 3 ? 1 : part <= 2 / 3 ? 2 : 3;
  return Math.max(1, base - (misses >= 2 ? 1 : 0)) as 1 | 2 | 3;
}

/** Moves the best word for this round to the front: the target tier, else the closest easier one, else anything. Order is otherwise kept. */
export function pickFor(deck: readonly string[], tier: 1 | 2 | 3, seen: readonly string[] = []): string[] {
  // Words not shown in earlier games always come before repeats.
  const old = new Set(seen);
  const fresh = deck.some((w) => !old.has(promptKey(w)));
  for (const t of [tier, tier - 1, tier - 2, tier + 1, tier + 2]) {
    const i = deck.findIndex((w) => tierOf(w) === t && (!fresh || !old.has(promptKey(w))));
    if (i >= 0) return [deck[i]!, ...deck.slice(0, i), ...deck.slice(i + 1)];
  }
  return deck.slice();
}

export function issuedPrompts(s: SketchState): string[] {
  return s.promptHistory ?? [promptKey(s.word)];
}

function recordPrompt(history: readonly string[], word: string): string[] {
  const key = promptKey(word);
  return [...history.filter((seen) => seen !== key), key];
}

export function createGame(
  players: number,
  words: string[],
  rng: Rng,
  turnsEach = TURNS_EACH,
  history: readonly string[] = [],
  rounds?: number,
  targetScore?: number,
): SketchState {
  const unique = uniquePrompts(words);
  const isRace = typeof targetScore === 'number' && targetScore > 0;
  const totalRounds = isRace ? Math.min(unique.length, POINT_RACE_MAX_ROUNDS) : (rounds ?? players * turnsEach);
  const minNeeded = isRace ? Math.min(players * turnsEach, 4) : totalRounds;
  if (unique.length < minNeeded) throw new Error(`Need at least ${minNeeded} words`);
  const lastIssued = new Map(history.map((key, index) => [key, index]));
  // Unseen prompts stay shuffled. When the pack runs low, bring back the oldest prompts first.
  const order = (word: string) => lastIssued.get(promptKey(word)) ?? -1;
  const deck = pickFor(shuffle(unique, rng).sort((a, b) => order(a) - order(b)), targetTier(1, isRace ? 12 : totalRounds), history);
  return {
    players,
    deck: deck.slice(1),
    promptHistory: recordPrompt(history, deck[0]!),
    round: 1,
    totalRounds,
    ...(isRace ? { targetScore } : {}),
    drawer: 0,
    word: deck[0]!,
    phase: 'reveal',
    endsAt: null,
    correct: [],
    scores: Array(players).fill(0),
    ended: null,
  };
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
  const startedAt = now + COUNTDOWN_MS;
  return { ...s, phase: 'drawing', startedAt, endsAt: roundMs === null ? null : startedAt + roundMs };
}

/** True during the 3-2-1, before anyone may draw or guess. */
export function countingDown(s: SketchState, now: number): boolean {
  return s.phase === 'drawing' && typeof s.startedAt === 'number' && now < s.startedAt;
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
  // The screens block guessing during the 3-2-1; a guess that lands anyway still counts.
  if (s.correct.length > 0) return s;
  const quick = typeof s.startedAt === 'number' && now - s.startedAt <= QUICK_MS;
  const points = GUESS_POINTS + (quick ? QUICK_BONUS : 0);
  const drawer = DRAWER_POINTS + (quick ? QUICK_BONUS : 0);
  const scores = s.scores.slice();
  scores[seat]! += points;
  scores[s.drawer]! += drawer;
  // The first correct guess ends the round: nobody waits for everyone else.
  return endRound({ ...s, scores, correct: [{ seat, at: now, points, drawer, quick }] }, 'first-guess');
}

/** What the drawer earned this round. */
export function drawerEarned(s: SketchState): number {
  return s.correct.reduce((sum, c) => sum + (c.drawer ?? DRAWER_POINTS), 0);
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

/** True when the match is finished (Point Race target reached or final round played). */
export function matchOver(s: SketchState): boolean {
  if (typeof s.targetScore === 'number' && Math.max(...s.scores) >= s.targetScore) return true;
  return s.round >= s.totalRounds || s.deck.length === 0;
}

export function nextRound(s: SketchState): SketchState {
  if (s.phase !== 'roundEnd') return s;
  if (matchOver(s)) return { ...s, phase: 'over' };
  const misses = s.correct.length > 0 ? 0 : (s.misses ?? 0) + 1;
  const pacing = typeof s.targetScore === 'number' ? 12 : s.totalRounds;
  const deck = pickFor(s.deck, targetTier(s.round + 1, pacing, misses), issuedPrompts(s));
  return {
    ...s,
    misses,
    round: s.round + 1,
    drawer: (s.drawer + 1) % s.players,
    word: deck[0]!,
    promptHistory: recordPrompt(issuedPrompts(s), deck[0]!),
    deck: deck.slice(1),
    phase: 'reveal',
    correct: [],
    startedAt: null,
    ended: null,
  };
}

export function canSkipWord(s: SketchState): boolean {
  if (s.phase !== 'reveal') return false;
  if (typeof s.targetScore === 'number') return s.deck.length > 0;
  return s.deck.length > s.totalRounds - s.round;
}

/** Issued prompts, including skips, stay out of the deck for the rest of the match. Skipping costs the drawer SKIP_PENALTY. */
export function skipWord(s: SketchState): SketchState {
  if (!canSkipWord(s)) return s;
  const [word, ...deck] = pickFor(s.deck, tierOf(s.word), issuedPrompts(s));
  const scores = s.scores.slice();
  scores[s.drawer]! -= SKIP_PENALTY;
  return { ...s, scores, word: word!, deck, promptHistory: recordPrompt(issuedPrompts(s), word!) };
}

export function winners(s: SketchState): Seat[] {
  const best = Math.max(...s.scores);
  return s.scores.flatMap((v, i) => (v === best ? [i] : []));
}

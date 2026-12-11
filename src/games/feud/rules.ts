/**
 * Era Feud, 2–4 players. A survey game about Millennials, Gen Z and Gen Alpha.
 *
 * Each round shows a survey question with its top answers hidden.
 * - Face-off: everyone secretly types one answer at once. The highest answer on
 *   the board wins control; equally high goes to whoever locked in first. Every
 *   answer found goes into the bank. Nobody on the board: control rotates.
 * - Play: the player in control names answers one at a time against the clock.
 *   Each answer found adds its points to the bank. A wrong answer, or running out
 *   of time, is a strike. Clear the board and the bank is theirs.
 * - Steal: at the strike limit every other player secretly types one answer.
 *   The first to lock in an answer on the board takes the bank. Nobody does: the
 *   player in control keeps it.
 * The second-to-last round pays double and the last pays triple. Highest score
 * wins; a tie is shared.
 *
 * Face-off and steal answers stay hidden until they are scored (see the registry).
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt, shuffle } from '../../engine/rng';
import { closeEnough, norm } from '../answers';
import { SURVEYS, type FeudEra, type FeudSurvey } from './surveys';

export const ROUND_OPTIONS = [4, 6] as const;
export const ERA_OPTIONS = ['rotate', 'mil', 'genz', 'alpha'] as const;
export type EraOption = (typeof ERA_OPTIONS)[number];
export const LEVELS = ['medium', 'challenging', 'hard'] as const;
export type FeudLevel = (typeof LEVELS)[number];
/** Answers on the board and strikes allowed, by difficulty. */
export const BOARD: Record<FeudLevel, { answers: number; strikes: number }> = {
  medium: { answers: 6, strikes: 3 },
  challenging: { answers: 7, strikes: 3 },
  hard: { answers: 8, strikes: 2 },
};
export const MAX_GUESS = 60;

export interface FeudOptions {
  rounds?: number;
  era?: EraOption;
  level?: FeudLevel;
}

export interface FeudRound {
  survey: number;
  /** Who found each board answer (null = nobody). */
  found: (Seat | null)[];
  winner: Seat | null;
  bank: number;
  how: 'clear' | 'steal' | 'held';
  mult: number;
}

export interface FeudState {
  players: number;
  level: FeudLevel;
  deck: number[];
  total: number;
  idx: number;
  phase: 'faceoff' | 'play' | 'steal';
  /** Who found each board answer so far (null = still hidden). */
  found: (Seat | null)[];
  bank: number;
  controller: Seat | null;
  strikes: number;
  /** Wrong answers in play, shown to everyone. */
  misses: string[];
  /** Face-off or steal answers; other seats' are hidden online. */
  guesses: (string | null)[];
  order: Seat[];
  scores: number[];
  last: FeudRound | null;
  result: GameStatus;
}

export type FeudMove = { kind: 'guess'; text: string; at?: string };

export const surveyOf = (s: Pick<FeudState, 'deck' | 'idx'>): FeudSurvey => SURVEYS[s.deck[s.idx]!]!;
export const boardSize = (s: Pick<FeudState, 'deck' | 'idx' | 'level'>) => Math.min(BOARD[s.level].answers, surveyOf(s).ans.length);
export const strikeLimit = (s: Pick<FeudState, 'level'>) => BOARD[s.level].strikes;
/** Second-to-last round pays double, the last triple. */
export function multOf(s: Pick<FeudState, 'idx' | 'total'>): number {
  if (s.total >= 3 && s.idx === s.total - 1) return 3;
  if (s.total >= 3 && s.idx === s.total - 2) return 2;
  return 1;
}
export const atOf = (s: Pick<FeudState, 'idx' | 'phase' | 'found' | 'strikes'>) => `${s.idx}:${s.phase}:${s.found.filter((f) => f !== null).length}:${s.strikes}`;

function buildDeck(era: EraOption, total: number, rng: Rng): number[] {
  const byEra = (e: FeudEra) => shuffle(SURVEYS.flatMap((x, i) => (x.era === e ? [i] : [])), rng);
  if (era !== 'rotate') return byEra(era).slice(0, total);
  const piles = shuffle(['mil', 'genz', 'alpha'] as FeudEra[], rng).map(byEra);
  return Array.from({ length: total }, (_, i) => piles[i % 3]![Math.floor(i / 3)]!);
}

export function createState(players: number, options: FeudOptions, rng: Rng): FeudState {
  if (players < 2 || players > 4) throw new Error('Era Feud needs 2–4 players');
  const total = ROUND_OPTIONS.includes(options.rounds as (typeof ROUND_OPTIONS)[number]) ? options.rounds! : 4;
  const era: EraOption = ERA_OPTIONS.includes(options.era as EraOption) ? options.era! : 'rotate';
  const level: FeudLevel = LEVELS.includes(options.level as FeudLevel) ? options.level! : 'medium';
  const s: FeudState = {
    players,
    level,
    deck: buildDeck(era, total, rng),
    total,
    idx: 0,
    phase: 'faceoff',
    found: [],
    bank: 0,
    controller: null,
    strikes: 0,
    misses: [],
    guesses: Array.from({ length: players }, () => null),
    order: [],
    scores: Array.from({ length: players }, () => 0),
    last: null,
    result: { kind: 'playing' },
  };
  return { ...s, found: Array.from({ length: boardSize(s) }, () => null) };
}

const words = (t: string) => t.split(' ').filter(Boolean);
const digits = (t: string) => t.match(/\d+/g)?.join(' ') ?? '';
const contains = (big: string[], small: string[]) => small.length > 0 && big.some((_, i) => small.every((w, j) => big[i + j] === w));

function forms(t: string, alt?: string): string[] {
  const base = [t, t.replace(/\(.*?\)/g, ''), ...(t.match(/\((.*?)\)/g) ?? []).map((m) => m.slice(1, -1)), ...(alt ? alt.split(/[,/]/) : [])];
  return [...new Set(base.map(norm).filter(Boolean))];
}

/** How well a typed answer matches a board answer: 2 = the answer itself, 1 = clearly part of it, 0 = no. */
export function matchLevel(text: string, t: string, alt?: string): 0 | 1 | 2 {
  const g = norm(text);
  if (!g) return 0;
  let best: 0 | 1 | 2 = 0;
  for (const f of forms(t, alt)) {
    if (digits(g) !== digits(f)) continue;
    if (closeEnough(g, f)) return 2;
    const gw = words(g);
    const fw = words(f);
    // "Fresh Prince" for "The Fresh Prince of Bel-Air"; "Nintendo 64 console" for "Nintendo 64".
    const part = (g.replace(/ /g, '').length >= 4 && contains(fw, gw) && g.length * 2 >= f.length) || (f.replace(/ /g, '').length >= 4 && contains(gw, fw) && gw.length <= fw.length + 3);
    if (part) best = 1;
  }
  return best;
}

/** The board answer a typed answer names: the best match, the highest on the board first. */
export function findAnswer(s: Pick<FeudState, 'deck' | 'idx' | 'level' | 'found'>, text: string, includeFound = false): number {
  const ans = surveyOf(s).ans.slice(0, boardSize(s));
  let pick = -1;
  let level = 0;
  ans.forEach((a, i) => {
    if (!includeFound && s.found[i] !== null && s.found[i] !== undefined) return;
    const m = matchLevel(text, a.t, a.alt);
    if (m > level) {
      level = m;
      pick = i;
    }
  });
  return pick;
}

const seatsOf = (s: FeudState) => Array.from({ length: s.players }, (_, i) => i);
const stealers = (s: FeudState) => seatsOf(s).filter((i) => i !== s.controller);
function waiting(s: FeudState): Seat[] {
  if (s.result.kind !== 'playing') return [];
  if (s.phase === 'play') return s.controller === null ? [] : [s.controller];
  return (s.phase === 'faceoff' ? seatsOf(s) : stealers(s)).filter((i) => !s.order.includes(i));
}

function reveal(s: FeudState, i: number, seat: Seat): FeudState {
  const p = surveyOf(s).ans[i]!.p * multOf(s);
  return { ...s, found: s.found.map((f, j) => (j === i ? seat : f)), bank: s.bank + p };
}

const cleared = (s: FeudState) => s.found.every((f) => f !== null);

function endRound(s: FeudState, winner: Seat | null, how: FeudRound['how'], events: GameEvent[]): FeudState {
  const scores = s.scores.map((n, i) => (i === winner ? n + s.bank : n));
  const last: FeudRound = { survey: s.deck[s.idx]!, found: s.found, winner, bank: s.bank, how, mult: multOf(s) };
  events.push({ kind: 'round', winner, how });
  const base: FeudState = { ...s, scores, last, phase: 'faceoff', bank: 0, controller: null, strikes: 0, misses: [], guesses: s.guesses.map(() => null), order: [] };
  if (s.idx + 1 >= s.total) {
    const best = Math.max(...scores);
    const winners = seatsOf(s).filter((i) => scores[i] === best);
    events.push({ kind: 'win', winners });
    return { ...base, result: { kind: 'won', winners } };
  }
  const next = { ...base, idx: s.idx + 1 };
  return { ...next, found: Array.from({ length: boardSize(next) }, () => null) };
}

function settleFaceoff(s: FeudState, events: GameEvent[]): FeudState {
  let next = s;
  let best = Infinity;
  let controller: Seat | null = null;
  // Lock-in order: an equally high answer goes to whoever was first.
  const order = [...s.order, ...seatsOf(s).filter((i) => !s.order.includes(i))];
  for (const seat of order) {
    const text = s.guesses[seat];
    if (!text) continue;
    const i = findAnswer(next, text);
    if (i < 0) {
      const dup = findAnswer(next, text, true);
      if (dup >= 0 && dup < best) {
        best = dup;
        controller = seat;
      }
      continue;
    }
    next = reveal(next, i, seat);
    events.push({ kind: 'hit', seat, answer: i });
    if (i < best) {
      best = i;
      controller = seat;
    }
  }
  if (controller === null) controller = s.idx % s.players;
  next = { ...next, phase: 'play', controller, guesses: s.guesses.map(() => null), order: [] };
  events.push({ kind: 'control', seat: controller });
  return cleared(next) ? endRound(next, controller, 'clear', events) : next;
}

function settleSteal(s: FeudState, events: GameEvent[]): FeudState {
  for (const seat of s.order) {
    const i = findAnswer(s, s.guesses[seat] ?? '');
    if (i >= 0) {
      events.push({ kind: 'hit', seat, answer: i });
      return endRound(reveal(s, i, seat), seat, 'steal', events);
    }
  }
  return endRound(s, s.controller, 'held', events);
}

function strike(s: FeudState, miss: string, events: GameEvent[]): FeudState {
  const next = { ...s, strikes: s.strikes + 1, misses: [...s.misses, miss] };
  events.push({ kind: 'strike', count: next.strikes });
  return next.strikes >= strikeLimit(s) ? { ...next, phase: 'steal', order: [], guesses: s.guesses.map(() => null) } : next;
}

export function canMove(s: FeudState, seat: Seat): boolean {
  return waiting(s).includes(seat);
}

export function legalMoves(s: FeudState, seat: Seat): FeudMove[] {
  if (!canMove(s, seat)) return [];
  return surveyOf(s)
    .ans.slice(0, boardSize(s))
    .filter((_, i) => s.found[i] === null)
    .map((a) => ({ kind: 'guess', text: a.t }));
}

export function applyMove(state: FeudState, seat: Seat, move: FeudMove): Transition<FeudState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (move?.at !== undefined && move.at !== atOf(state)) throw new Error('Too late, the board moved on.');
  if (!canMove(state, seat)) throw new Error(state.phase === 'play' ? 'It’s not your turn.' : 'You already locked in.');
  if (move?.kind !== 'guess' || typeof move.text !== 'string') throw new Error('Type an answer.');
  const text = move.text.replace(/\s+/g, ' ').trim().slice(0, MAX_GUESS);
  if (!norm(text)) throw new Error('Type an answer.');
  const events: GameEvent[] = [];
  if (state.phase === 'play') {
    const i = findAnswer(state, text);
    if (i < 0 && findAnswer(state, text, true) >= 0) throw new Error('That one’s already on the board.');
    if (i < 0) return { state: strike(state, text, events), events };
    const s = reveal(state, i, seat);
    events.push({ kind: 'hit', seat, answer: i });
    return { state: cleared(s) ? endRound(s, seat, 'clear', events) : s, events };
  }
  // Face-off and steal answers are secret until everyone is in.
  const s = { ...state, guesses: state.guesses.map((g, i) => (i === seat ? text : g)), order: [...state.order, seat] };
  events.push({ kind: 'locked', seat });
  if (waiting(s).length) return { state: s, events };
  return { state: s.phase === 'faceoff' ? settleFaceoff(s, events) : settleSteal(s, events), events };
}

/** Time is up: a face-off or steal goes with the answers that are in; in play it is a strike. */
export function onTimeout(state: FeudState): Transition<FeudState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  if (state.phase === 'faceoff') return { state: settleFaceoff(state, events), events };
  if (state.phase === 'steal') return { state: settleSteal(state, events), events };
  return { state: strike(state, '⏱ out of time', events), events };
}

/** The computer knows the popular answers some of the time. */
export function chooseMove(s: FeudState, _seat: Seat, level: AiLevel, rng: Rng): FeudMove {
  const at = atOf(s);
  const open = legalMoves(s, _seat);
  const odds = level === 'simple' ? 0.45 : 0.7;
  if (open.length && rng() < odds) {
    // Popular answers come to mind first.
    const i = Math.min(open.length - 1, Math.floor(rng() * rng() * open.length));
    return { ...open[i]!, at };
  }
  const shown = new Set(surveyOf(s).ans.map((a) => norm(a.t)));
  const other = SURVEYS.flatMap((x) => x.ans.map((a) => a.t)).filter((t) => !shown.has(norm(t)) && findAnswer(s, t, true) < 0);
  return { kind: 'guess', text: other[randomInt(rng, other.length)] ?? 'Pass', at };
}

export const feudRules: GameRules<FeudState, FeudMove, FeudOptions> = {
  id: 'feud',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => waiting(s)[0] ?? null,
  canMove,
  // A fresh clock for every answer in play, one clock for a face-off or steal.
  turnKey: (s) => atOf(s),
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

/** Hide other players' face-off and steal answers until they are scored. */
export function redactFeud(s: FeudState, seat: Seat | null, over: boolean): FeudState {
  if (over) return s;
  return { ...s, guesses: s.guesses.map((g, i) => (i === seat ? g : null)) };
}

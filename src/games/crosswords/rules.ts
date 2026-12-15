/**
 * Cross Words, 1–4 players: one crossword, everyone racing to fill it.
 *
 * - Pick a clue, type the answer, check it. Right: the word locks in under your
 *   colour and scores 10 a letter. Wrong: lose half that, and sit out until
 *   someone solves a word (or everyone has tried).
 * - Stuck? Pass. When everyone still in has passed, or the clock runs out, one
 *   word is revealed for nobody: the one with the most letters already showing.
 * - When every word is in, the highest score wins.
 *
 * In a room everyone plays at once on their own phone; on one screen players
 * take turns. Letters you type stay on your own screen until you check.
 */
import { ACCURACY } from '../../engine/computer';
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { CROSS_PUZZLES, type CrossPuzzle } from './puzzles';

/** Points a letter for a right answer; a wrong check costs half. */
export const LETTER_POINTS = 10;
/** Marks a word that was revealed for nobody. */
export const REVEALED = -1;

export interface CrossOptions {
  /** A puzzle id, or 'random'. */
  puzzle?: string;
}

export interface CrossState {
  players: number;
  p: number;
  /** Per entry: null open, REVEALED, or the seat that solved it. */
  solved: (Seat | null)[];
  /** Players sitting out after a wrong check. */
  locked: Seat[];
  /** Players who passed since the last word fell or was tried. */
  passed: Seat[];
  /** Whose turn it is on one screen (in a room anyone may play). */
  turn: Seat;
  scores: number[];
  result: GameStatus;
}

export type CrossMove = { kind: 'word'; e: number; text: string; at?: string } | { kind: 'pass'; at?: string };

export interface Entry {
  answer: string;
  clue: string;
  x: number;
  y: number;
  dir: 'a' | 'd';
  /** The printed clue number. */
  n: number;
}

/** A puzzle's entries with their printed numbers, numbered by start square, row by row. */
export function entriesOf(p: CrossPuzzle): Entry[] {
  const starts = [...new Set(p.entries.map(([, , x, y]) => y * 1000 + x))].sort((a, b) => a - b);
  return p.entries.map(([answer, clue, x, y, dir]) => ({ answer, clue, x, y, dir, n: starts.indexOf(y * 1000 + x) + 1 }));
}

/** The squares an entry covers, as [x, y]. */
export function cellsOf(e: Pick<Entry, 'answer' | 'x' | 'y' | 'dir'>): [number, number][] {
  return Array.from(e.answer, (_, i) => (e.dir === 'a' ? [e.x + i, e.y] : [e.x, e.y + i]));
}

export const puzzleOf = (s: Pick<CrossState, 'p'>): CrossPuzzle => CROSS_PUZZLES[s.p]!;
export const openCount = (s: Pick<CrossState, 'solved'>) => s.solved.filter((x) => x === null).length;
/** Changes whenever a word falls, so a stale check is refused. */
export const atOf = (s: Pick<CrossState, 'solved'>) => `${s.solved.length - openCount(s)}`;
/** Only letters and digits go in the grid. */
export const clean = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Letters showing on the grid: every square of a solved or revealed word. Key is y * 1000 + x. */
export function shownLetters(s: Pick<CrossState, 'p' | 'solved'>): Map<number, string> {
  const shown = new Map<number, string>();
  entriesOf(puzzleOf(s)).forEach((e, i) => {
    if (s.solved[i] === null) return;
    cellsOf(e).forEach(([x, y], k) => shown.set(y * 1000 + x, e.answer[k]!));
  });
  return shown;
}

/** How many of an entry's squares are already showing. */
function showing(s: CrossState, i: number): number {
  const shown = shownLetters(s);
  const e = entriesOf(puzzleOf(s))[i]!;
  return cellsOf(e).filter(([x, y]) => shown.has(y * 1000 + x)).length;
}

export function createState(players: number, options: CrossOptions, rng: Rng): CrossState {
  if (players < 1 || players > 4) throw new Error('Cross Words needs 1–4 players');
  const chosen = CROSS_PUZZLES.findIndex((p) => p.id === options.puzzle);
  const p = chosen >= 0 ? chosen : Math.floor(rng() * CROSS_PUZZLES.length);
  const seats = Array.from({ length: players }, (_, i) => i);
  return { players, p, solved: CROSS_PUZZLES[p]!.entries.map(() => null), locked: [], passed: [], turn: 0, scores: seats.map(() => 0), result: { kind: 'playing' } };
}

const seatsOf = (s: CrossState) => Array.from({ length: s.players }, (_, i) => i);
const eligible = (s: CrossState) => seatsOf(s).filter((i) => !s.locked.includes(i));

function nextTurn(s: CrossState, from: Seat): Seat {
  const el = eligible(s);
  if (!el.length) return s.turn;
  const order = [...seatsOf(s).filter((i) => i > from), ...seatsOf(s).filter((i) => i <= from)];
  return order.find((i) => el.includes(i)) ?? el[0]!;
}

/** Ends the game once every word is in. */
function settle(s: CrossState, events: GameEvent[]): CrossState {
  if (openCount(s) > 0) return s;
  const best = Math.max(...s.scores);
  const winners = seatsOf(s).filter((i) => s.scores[i] === best);
  events.push({ kind: 'win', winners });
  return { ...s, result: { kind: 'won', winners } };
}

/** Reveals, for nobody, the open word with the most letters showing (shortest first on a tie). */
function reveal(s: CrossState, events: GameEvent[]): CrossState {
  const entries = entriesOf(puzzleOf(s));
  const open = s.solved.flatMap((x, i) => (x === null ? [i] : []));
  if (!open.length) return s;
  const pick = [...open].sort((a, b) => showing(s, b) - showing(s, a) || entries[a]!.answer.length - entries[b]!.answer.length || a - b)[0]!;
  events.push({ kind: 'reveal', e: pick });
  const solved = s.solved.map((x, i) => (i === pick ? REVEALED : x));
  return settle({ ...s, solved, locked: [], passed: [] }, events);
}

export function canMove(s: CrossState, seat: Seat): boolean {
  return s.result.kind === 'playing' && eligible(s).includes(seat);
}

export function legalMoves(s: CrossState, seat: Seat): CrossMove[] {
  if (!canMove(s, seat)) return [];
  const at = atOf(s);
  const entries = entriesOf(puzzleOf(s));
  return [{ kind: 'pass', at }, ...s.solved.flatMap((x, e) => (x === null ? [{ kind: 'word' as const, e, text: entries[e]!.answer, at }] : []))];
}

export function applyMove(state: CrossState, seat: Seat, move: CrossMove): Transition<CrossState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error('You sit this one out.');
  if (move?.at !== undefined && move.at !== atOf(state)) throw new Error('Too late: the board has changed.');
  const events: GameEvent[] = [];

  if (move?.kind === 'pass') {
    events.push({ kind: 'pass', seat });
    const passed = [...new Set([...state.passed, seat])];
    const s = { ...state, passed };
    // Everyone still in is stuck: show a word so the game keeps moving.
    if (eligible(s).every((i) => passed.includes(i))) {
      const r = reveal(s, events);
      return { state: { ...r, turn: nextTurn(r, seat) }, events };
    }
    return { state: { ...s, turn: nextTurn(s, seat) }, events };
  }

  if (move?.kind !== 'word') throw new Error('Pick a clue.');
  const entries = entriesOf(puzzleOf(state));
  const e = move.e;
  if (!Number.isInteger(e) || e < 0 || e >= entries.length || state.solved[e] !== null) throw new Error('Pick a clue that is still open.');
  const answer = entries[e]!.answer;
  const text = clean(String(move.text ?? ''));
  if (text.length !== answer.length) throw new Error(`Fill all ${answer.length} squares first.`);
  const worth = answer.length * LETTER_POINTS;

  if (text === answer) {
    events.push({ kind: 'found', seat, e });
    const scores = state.scores.map((x, i) => (i === seat ? x + worth : x));
    const s = settle({ ...state, solved: state.solved.map((x, i) => (i === e ? seat : x)), scores, locked: [], passed: [] }, events);
    return { state: { ...s, turn: nextTurn(s, seat) }, events };
  }
  events.push({ kind: 'miss', seat, e });
  let s: CrossState = { ...state, scores: state.scores.map((x, i) => (i === seat ? x - worth / 2 : x)), locked: [...state.locked, seat], passed: [] };
  // Everyone has tried and missed: they may all go again.
  if (!eligible(s).length) s = { ...s, locked: [] };
  return { state: { ...s, turn: nextTurn(s, seat) }, events };
}

/** Time is up: a word is revealed for nobody and the next player goes. */
export function onTimeout(state: CrossState): Transition<CrossState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  const r = reveal(state, events);
  return { state: { ...r, turn: nextTurn(r, state.turn) }, events };
}

/** The computer solves the word with the most letters showing some of the time. */
export function chooseMove(s: CrossState, _seat: Seat, level: AiLevel, rng: Rng): CrossMove {
  const at = atOf(s);
  const entries = entriesOf(puzzleOf(s));
  const open = s.solved.flatMap((x, i) => (x === null ? [i] : []));
  if (!open.length) return { kind: 'pass', at };
  const roll = rng();
  const sharp = ACCURACY[level] * 0.7;
  if (roll < sharp) {
    const best = [...open].sort((a, b) => showing(s, b) - showing(s, a))[0]!;
    return { kind: 'word', e: best, text: entries[best]!.answer, at };
  }
  if (roll < sharp + 0.15) {
    const e = open[Math.floor(rng() * open.length)]!;
    const answer = entries[e]!.answer;
    const wrong = Array.from(answer, (c, i) => (i === answer.length - 1 ? (c === 'E' ? 'A' : 'E') : c)).join('');
    return { kind: 'word', e, text: wrong, at };
  }
  return { kind: 'pass', at };
}

export const crossWordsRules: GameRules<CrossState, CrossMove, CrossOptions> = {
  id: 'crosswords',
  minPlayers: 1,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind !== 'playing' ? null : eligible(s).includes(s.turn) ? s.turn : (eligible(s)[0] ?? null)),
  canMove,
  // One clock for each word: it restarts whenever a word falls.
  turnKey: (s) => atOf(s),
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

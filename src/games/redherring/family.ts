/**
 * Red Herring, Family mode: 2–4 players race on the same board.
 *
 * - Pick four and commit. The first to lock a true Link scores it; harder Links
 *   score more (100, 200, 300, 400, easiest first). The words leave the board.
 * - Each player has their own four Assumptions. A wrong four, or a Red Herring
 *   Bait, costs only you. Out of Assumptions, you sit out the rest.
 * - The game ends when every Link is found, or everyone still playing is out
 *   (the rest are shown). Highest score wins.
 *
 * In a room everyone plays at once; on one screen players take turns.
 */
import { ACCURACY } from '../../engine/computer';
import { shuffle } from '../../engine/rng';
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { MAX_ASSUMPTIONS } from './game';
import { RH_PUZZLES, type RhPuzzle } from './puzzles';

export const LINK_POINTS = [100, 200, 300, 400];

export interface FamilyOptions {
  /** A puzzle id, or random. */
  puzzle?: string;
}

export interface FamilyState {
  players: number;
  p: number;
  order: string[];
  /** Links found, in order, with who found them (null: shown at the end). */
  found: { link: number; by: Seat | null }[];
  left: number[];
  scores: number[];
  /** Wrong fours each player has tried, as sorted keys (a repeat costs nothing). */
  tried: string[][];
  turn: Seat;
  result: GameStatus;
}

export type FamilyMove = { kind: 'commit'; words: string[]; at?: string };

export const puzzleOf = (s: Pick<FamilyState, 'p'>): RhPuzzle => RH_PUZZLES[s.p]!;
export const atOf = (s: Pick<FamilyState, 'found'>) => `${s.found.length}`;
const keyOf = (w: string[]) => [...w].sort().join('|');
const seatsOf = (s: FamilyState) => Array.from({ length: s.players }, (_, i) => i);
export const stillIn = (s: FamilyState) => seatsOf(s).filter((i) => s.left[i]! > 0);

export function createFamily(players: number, options: FamilyOptions, rng: Rng): FamilyState {
  // A room may start with just one person: then it plays as a solo board.
  if (players < 1 || players > 4) throw new Error('Red Herring needs 1–4 players');
  const chosen = RH_PUZZLES.findIndex((x) => x.id === options.puzzle);
  const p = chosen >= 0 ? chosen : Math.floor(rng() * RH_PUZZLES.length);
  const seats = Array.from({ length: players }, () => 0);
  return {
    players,
    p,
    order: shuffle(RH_PUZZLES[p]!.tiles.map((t) => t.w), rng),
    found: [],
    left: seats.map(() => MAX_ASSUMPTIONS),
    scores: seats.map(() => 0),
    tried: seats.map(() => []),
    turn: 0,
    result: { kind: 'playing' },
  };
}

function nextTurn(s: FamilyState, from: Seat): Seat {
  const live = stillIn(s);
  if (!live.length) return s.turn;
  const order = [...seatsOf(s).filter((i) => i > from), ...seatsOf(s).filter((i) => i <= from)];
  return order.find((i) => live.includes(i)) ?? live[0]!;
}

function finish(s: FamilyState, events: GameEvent[]): FamilyState {
  const puzzle = puzzleOf(s);
  const done = s.found.length === puzzle.links.length;
  if (!done && stillIn(s).length) return s;
  // Everyone is out: the rest of the Links are shown for nobody.
  const shown = new Set(s.found.map((f) => f.link));
  const rest = puzzle.links.map((_, i) => i).filter((i) => !shown.has(i)).map((link) => ({ link, by: null }));
  const best = Math.max(...s.scores);
  const winners = seatsOf(s).filter((i) => s.scores[i] === best);
  events.push({ kind: 'win', winners });
  return { ...s, found: [...s.found, ...rest], order: [], result: { kind: 'won', winners } };
}

export function canMove(s: FamilyState, seat: Seat): boolean {
  return s.result.kind === 'playing' && s.left[seat]! > 0;
}

export function applyFamily(state: FamilyState, seat: Seat, move: FamilyMove): Transition<FamilyState> {
  if (state.result.kind !== 'playing') throw new Error('The puzzle is over.');
  if (!canMove(state, seat)) throw new Error('You are out of Assumptions.');
  if (move?.at !== undefined && move.at !== atOf(state)) throw new Error('Too late: that Link was just taken.');
  const words = Array.isArray(move?.words) ? move.words : [];
  const pick = new Set(words);
  if (pick.size !== 4 || words.some((w) => !state.order.includes(w))) throw new Error('Pick four words on the board.');
  const puzzle = puzzleOf(state);
  const events: GameEvent[] = [];
  const link = puzzle.links.findIndex((l) => l.words.every((w) => pick.has(w)));
  if (link >= 0) {
    events.push({ kind: 'link', seat, link });
    const scores = state.scores.map((x, i) => (i === seat ? x + LINK_POINTS[link]! : x));
    let s: FamilyState = { ...state, found: [...state.found, { link, by: seat }], order: state.order.filter((w) => !pick.has(w)), scores };
    s = finish(s, events);
    return { state: { ...s, turn: nextTurn(s, seat) }, events };
  }
  const key = keyOf(words);
  if (state.tried[seat]!.includes(key)) {
    events.push({ kind: 'repeat', seat });
    return { state, events };
  }
  const bait = puzzle.baits.findIndex((b) => b.words.every((w) => pick.has(w)));
  const close = puzzle.links.some((l, i) => !state.found.some((f) => f.link === i) && l.words.filter((w) => pick.has(w)).length === 3);
  events.push(bait >= 0 ? { kind: 'bait', seat, bait } : close ? { kind: 'close', seat } : { kind: 'miss', seat });
  let s: FamilyState = {
    ...state,
    left: state.left.map((x, i) => (i === seat ? x - 1 : x)),
    tried: state.tried.map((t, i) => (i === seat ? [...t, key] : t)),
  };
  if (s.left[seat] === 0) events.push({ kind: 'out', seat });
  s = finish(s, events);
  return { state: { ...s, turn: nextTurn(s, seat) }, events };
}

/** The computer finds the easiest Link left some of the time, falls for the bait sometimes, or guesses. */
export function chooseFamily(s: FamilyState, _seat: Seat, level: AiLevel, rng: Rng): FamilyMove {
  const puzzle = puzzleOf(s);
  const at = atOf(s);
  const open = puzzle.links.map((l, i) => ({ l, i })).filter(({ i }) => !s.found.some((f) => f.link === i));
  const roll = rng();
  if (open.length && roll < ACCURACY[level] * 0.55) return { kind: 'commit', words: open[0]!.l.words, at };
  const bait = puzzle.baits.find((b) => b.words.every((w) => s.order.includes(w)));
  if (bait && roll < ACCURACY[level] * 0.55 + 0.2) return { kind: 'commit', words: bait.words, at };
  return { kind: 'commit', words: shuffle(s.order, rng).slice(0, 4), at };
}

export const redHerringFamilyRules: GameRules<FamilyState, FamilyMove, FamilyOptions> = {
  id: 'redherring',
  minPlayers: 1,
  maxPlayers: 4,
  setup: (players, options, rng) => createFamily(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind !== 'playing' ? null : canMove(s, s.turn) ? s.turn : (stillIn(s)[0] ?? null)),
  canMove,
  // One clock per Link: it restarts whenever a Link is taken.
  turnKey: (s) => atOf(s),
  legalMoves: (s, seat) => {
    if (!canMove(s, seat)) return [];
    const at = atOf(s);
    return puzzleOf(s).links.filter((_, i) => !s.found.some((f) => f.link === i)).map((l) => ({ kind: 'commit' as const, words: l.words, at }));
  },
  applyMove: (s, seat, move) => applyFamily(s, seat, move),
  // Time is up for this Link: the player whose turn it was loses an Assumption.
  onTimeout: (s) => {
    if (s.result.kind !== 'playing') return { state: s, events: [] };
    const seat = canMove(s, s.turn) ? s.turn : stillIn(s)[0];
    if (seat === undefined) return { state: s, events: [] };
    const events: GameEvent[] = [{ kind: 'miss', seat, timeout: true }];
    let next: FamilyState = { ...s, left: s.left.map((x, i) => (i === seat ? x - 1 : x)) };
    if (next.left[seat] === 0) events.push({ kind: 'out', seat });
    next = finish(next, events);
    return { state: { ...next, turn: nextTurn(next, seat) }, events };
  },
  status: (s) => s.result,
  chooseMove: chooseFamily,
};

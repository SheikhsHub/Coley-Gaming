/**
 * Hidden Link, 2–4 players.
 *
 * Twelve tiles hide four groups of three. Some tiles look as if they fit a
 * group they don't; the game never says which, or how many.
 * - Pick three tiles that belong together: +200, 400 or 600 by difficulty.
 * - Wrong: lose half, and sit out until everyone else has tried or a group falls.
 * - When three groups are found, the last three stand alone: first to pick what
 *   links them wins half. A wrong pick sits you out of that question.
 * If the clock runs out, groups still standing score nothing. Highest score
 * after the last puzzle wins; a tie goes to sudden-death puzzles.
 *
 * In a room everyone can play at once; on one screen players take turns.
 */
import { ACCURACY } from '../../engine/computer';
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { PUZZLES, type LinkPuzzle } from './puzzles';

import { LINK_PUZZLE_COUNTS as PUZZLE_COUNTS } from '../options';

/** Groups per puzzle, three tiles each. */
export const GROUPS = 4;
const ALL = Array.from({ length: GROUPS }, (_, g) => g);
export { PUZZLE_COUNTS };

export interface HiddenLinkOptions {
  puzzles?: number;
}

export interface Board {
  p: number;
  /** Tile ids in screen order; a tile id t is item t % 3 of group t / 3. */
  order: number[];
  /** Two links from other puzzles, offered with the real one for the last group. */
  decoys: string[];
}

export interface Found {
  g: number;
  seat: Seat;
}

export interface PuzzleResult {
  board: Board;
  solved: Found[];
  /** Who named the last link, if anyone. */
  linker: Seat | null;
  sudden: boolean;
}

export interface HiddenLinkState {
  players: number;
  boards: Board[];
  total: number;
  idx: number;
  inPlay: Seat[];
  phase: 'groups' | 'link';
  solved: Found[];
  locked: Seat[];
  /** Players who passed since the last group or link was tried; when all still in have passed, the puzzle ends. */
  passed?: Seat[];
  /** Whose turn it is on one screen (in a room anyone may play). */
  turn: Seat;
  options: string[];
  scores: number[];
  last: PuzzleResult | null;
  result: GameStatus;
}

export type HiddenLinkMove =
  | { kind: 'group'; tiles: number[]; at?: string }
  | { kind: 'link'; pick: string; at?: string }
  | { kind: 'pass'; at?: string };

export const boardOf = (s: Pick<HiddenLinkState, 'boards' | 'idx'>) => s.boards[s.idx]!;
export const puzzleOf = (s: Pick<HiddenLinkState, 'boards' | 'idx'>): LinkPuzzle => PUZZLES[boardOf(s).p]!;
export const isSudden = (s: Pick<HiddenLinkState, 'idx' | 'total'>) => s.idx >= s.total;
export const tileText = (p: LinkPuzzle, t: number) => p.groups[Math.floor(t / 3)]!.items[t % 3]!;
export const atOf = (s: Pick<HiddenLinkState, 'idx' | 'phase' | 'solved'>) => `${s.idx}:${s.phase}:${s.solved.length}`;
/** The group not yet found. */
export const lastGroup = (s: Pick<HiddenLinkState, 'solved'>) => ALL.find((g) => !s.solved.some((f) => f.g === g))!;

function makeBoard(p: number, rng: Rng): Board {
  const others = shuffle(PUZZLES.flatMap((q, i) => (i === p ? [] : q.groups.map((g) => g.link))), rng);
  return { p, order: shuffle(Array.from({ length: GROUPS * 3 }, (_, t) => t), rng), decoys: others.slice(0, 2) };
}

export function createState(players: number, options: HiddenLinkOptions, rng: Rng): HiddenLinkState {
  if (players < 2 || players > 4) throw new Error('Hidden Link needs 2–4 players');
  const total = PUZZLE_COUNTS.includes(options.puzzles as (typeof PUZZLE_COUNTS)[number]) ? options.puzzles! : 6;
  const ids = shuffle(PUZZLES.map((_, i) => i), rng);
  // The match climbs from medium to hard; the rest are sudden-death spares.
  const match = ids.slice(0, total).sort((a, b) => PUZZLES[a]!.v - PUZZLES[b]!.v);
  const boards = [...match, ...ids.slice(total)].map((p) => makeBoard(p, rng));
  const seats = Array.from({ length: players }, (_, i) => i);
  return { players, boards, total, idx: 0, inPlay: seats, phase: 'groups', solved: [], locked: [], turn: 0, options: [], scores: seats.map(() => 0), last: null, result: { kind: 'playing' } };
}

const eligible = (s: HiddenLinkState) => s.inPlay.filter((i) => !s.locked.includes(i));

/** The next player after `from` who may still play. */
function nextTurn(s: HiddenLinkState, from: Seat): Seat {
  const el = eligible(s);
  if (!el.length) return s.turn;
  const order = [...s.inPlay.filter((i) => i > from), ...s.inPlay.filter((i) => i <= from)];
  return order.find((i) => el.includes(i)) ?? el[0]!;
}

function leaders(scores: number[], among: Seat[]): Seat[] {
  const best = Math.max(...among.map((i) => scores[i]!));
  return among.filter((i) => scores[i] === best);
}

function finish(s: HiddenLinkState, linker: Seat | null, events: GameEvent[]): HiddenLinkState {
  const last: PuzzleResult = { board: boardOf(s), solved: s.solved, linker, sudden: isSudden(s) };
  events.push({ kind: 'done', seat: linker ?? undefined });
  const idx = s.idx + 1;
  const base: HiddenLinkState = { ...s, last, idx, phase: 'groups', solved: [], locked: [], passed: [], options: [] };
  if (idx >= s.total) {
    const pool = idx > s.total ? s.inPlay : s.inPlay.map((_, i) => i);
    const top = leaders(s.scores, pool);
    if (top.length === 1 || idx >= s.boards.length) {
      events.push({ kind: 'win', winners: top });
      return { ...base, idx: s.idx, result: { kind: 'won', winners: top } };
    }
    if (idx === s.total) events.push({ kind: 'sudden', seats: top });
    return { ...base, inPlay: top, turn: top[0]! };
  }
  return { ...base, turn: idx % s.players };
}

export function canMove(s: HiddenLinkState, seat: Seat): boolean {
  return s.result.kind === 'playing' && eligible(s).includes(seat);
}

export function legalMoves(s: HiddenLinkState, seat: Seat): HiddenLinkMove[] {
  if (!canMove(s, seat)) return [];
  const at = atOf(s);
  if (s.phase === 'link') return s.options.map((pick) => ({ kind: 'link', pick, at }));
  const open = ALL.filter((g) => !s.solved.some((f) => f.g === g));
  return [{ kind: 'pass', at }, ...open.map((g) => ({ kind: 'group' as const, tiles: [g * 3, g * 3 + 1, g * 3 + 2], at }))];
}

export function applyMove(state: HiddenLinkState, seat: Seat, move: HiddenLinkMove, rng: Rng): Transition<HiddenLinkState> {
  const t = play(state, seat, move, rng);
  // Any real try clears the passes; the puzzle ends only when everyone passes in a row.
  return move?.kind === 'pass' ? t : { ...t, state: { ...t.state, passed: [] } };
}

function play(state: HiddenLinkState, seat: Seat, move: HiddenLinkMove, rng: Rng): Transition<HiddenLinkState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error('You sit this one out.');
  if (move?.at !== undefined && move.at !== atOf(state)) throw new Error('Too late: the board has changed.');
  const events: GameEvent[] = [];
  const v = puzzleOf(state).v;
  const score = (n: number) => state.scores.map((x, i) => (i === seat ? x + n : x));

  if (move?.kind === 'pass') {
    events.push({ kind: 'pass', seat });
    const passed = [...new Set([...(state.passed ?? []), seat])];
    const s = { ...state, passed };
    // Everyone still in has passed: nobody can find the rest, so move on (groups left score nothing).
    if (eligible(s).every((i) => passed.includes(i))) return { state: finish(s, null, events), events };
    return { state: { ...s, turn: nextTurn(s, seat) }, events };
  }

  if (state.phase === 'link') {
    if (move?.kind !== 'link' || !state.options.includes(move.pick)) throw new Error('Pick a link.');
    const right = move.pick === puzzleOf(state).groups[lastGroup(state)]!.link;
    if (right) {
      const s = { ...state, scores: score(v / 2), solved: [...state.solved, { g: lastGroup(state), seat }] };
      events.push({ kind: 'linked', seat });
      return { state: finish(s, seat, events), events };
    }
    const s = { ...state, locked: [...state.locked, seat] };
    events.push({ kind: 'miss', seat });
    return { state: eligible(s).length ? { ...s, turn: nextTurn(s, seat) } : finish(s, null, events), events };
  }

  const tiles = move?.kind === 'group' ? move.tiles : null;
  if (!Array.isArray(tiles) || tiles.length !== 3 || new Set(tiles).size !== 3 || tiles.some((t) => !Number.isInteger(t) || t < 0 || t >= GROUPS * 3 || state.solved.some((f) => f.g === Math.floor(t / 3)))) {
    throw new Error('Pick three tiles that are still open.');
  }
  const g = Math.floor(tiles[0]! / 3);
  if (tiles.every((t) => Math.floor(t / 3) === g)) {
    const solved = [...state.solved, { g, seat }];
    events.push({ kind: 'found', seat, g });
    let s: HiddenLinkState = { ...state, scores: score(v), solved, locked: [] };
    if (solved.length === GROUPS - 1) {
      const real = puzzleOf(s).groups[lastGroup(s)]!.link;
      s = { ...s, phase: 'link', options: shuffle([real, ...boardOf(s).decoys], rng) };
      events.push({ kind: 'link' });
    }
    return { state: { ...s, turn: nextTurn(s, seat) }, events };
  }
  let s: HiddenLinkState = { ...state, scores: score(-v / 2), locked: [...state.locked, seat] };
  events.push({ kind: 'miss', seat });
  // Everyone has tried: they may all go again.
  if (!eligible(s).length) s = { ...s, locked: [] };
  return { state: { ...s, turn: nextTurn(s, seat) }, events };
}

/** Time is up: groups still standing score nothing. */
export function onTimeout(state: HiddenLinkState): Transition<HiddenLinkState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: finish(state, null, events), events };
}

/** The computer spots a group some of the time. */
export function chooseMove(s: HiddenLinkState, _seat: Seat, level: AiLevel, rng: Rng): HiddenLinkMove {
  const sharp = ACCURACY[level];
  const at = atOf(s);
  if (s.phase === 'link') {
    const real = puzzleOf(s).groups[lastGroup(s)]!.link;
    const wrong = s.options.filter((o) => o !== real);
    return { kind: 'link', pick: rng() < sharp + 0.2 ? real : wrong[Math.floor(rng() * wrong.length)]!, at };
  }
  const open = ALL.filter((g) => !s.solved.some((f) => f.g === g));
  const roll = rng();
  if (roll < sharp) {
    const g = open[Math.floor(rng() * open.length)]!;
    return { kind: 'group', tiles: [g * 3, g * 3 + 1, g * 3 + 2], at };
  }
  if (roll < sharp + 0.25) {
    const tiles = shuffle(open.flatMap((g) => [g * 3, g * 3 + 1, g * 3 + 2]), rng).slice(0, 3);
    return { kind: 'group', tiles, at };
  }
  return { kind: 'pass', at };
}

export const hiddenLinkRules: GameRules<HiddenLinkState, HiddenLinkMove, HiddenLinkOptions> = {
  id: 'hiddenlink',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind !== 'playing' ? null : eligible(s).includes(s.turn) ? s.turn : (eligible(s)[0] ?? null)),
  canMove,
  // One clock for the groups and one for the last link, however many tries.
  turnKey: (s) => `${s.idx}:${s.phase}`,
  legalMoves,
  applyMove,
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

/**
 * Red Herring, Table mode: 2–4 players each solve the same board on their own phone.
 *
 * - Everyone gets the same sixteen words at the same moment, and each player has
 *   their own board: your Links, your words and your three Assumptions.
 * - First to solve all four Links wins. If no one does, the most Links solved
 *   wins, then the most Assumptions left. A player at zero Assumptions sits out.
 * - A Red Herring Bait costs an Assumption and sets a "fell for it" mark. The
 *   marks are shown to everyone only when the round ends.
 * - Others see how many Links you have solved and how many Assumptions you have
 *   left, never which Links or which guesses (see `redactTable`).
 * - No clock: everyone plays at their own pace.
 *
 * Pure: no React, no DOM.
 */
import { ACCURACY } from '../../engine/computer';
import { shuffle } from '../../engine/rng';
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { MAX_ASSUMPTIONS, maxLinkOverlap } from './game';
import { RH_PUZZLES, type RhPuzzle } from './puzzles';

export type TableLevel = 1 | 2 | 3;

export interface TableOptions {
  /** 1 Apprentice, 2 Tactician, 3 Grandmaster. Unset: any puzzle. */
  level?: TableLevel;
  /** A puzzle id; wins over `level`. */
  puzzle?: string;
}

/** What the last commit told this player. Private to their seat. */
export type TableNote =
  | { kind: 'link'; link: number }
  | { kind: 'bait'; bait: number }
  | { kind: 'close'; match?: number }
  | { kind: 'miss'; match?: number }
  | { kind: 'repeat' };

export interface Board {
  /** Words still on this player's board, in screen order. */
  order: string[];
  /** Link indices this player has solved, in order. */
  solved: number[];
  left: number;
  /** Wrong fours already tried, as sorted keys (a repeat costs nothing). */
  tried: string[];
  /** Red Herring Baits (indices) this player fell for. */
  fell: number[];
  /** Commits made so far, so a screen can tell a new note from an old one. */
  moves: number;
  note: TableNote | null;
}

export interface TableState {
  players: number;
  p: number;
  boards: Board[];
  turn: Seat;
  result: GameStatus;
}

export type TableMove = { kind: 'commit'; words: string[] };

export const LINKS_TO_WIN = 4;

export const puzzleOf = (s: Pick<TableState, 'p'>): RhPuzzle => RH_PUZZLES[s.p]!;
const keyOf = (w: string[]) => [...w].sort().join('|');
const seatsOf = (s: Pick<TableState, 'players'>) => Array.from({ length: s.players }, (_, i) => i);

export function canMove(s: TableState, seat: Seat): boolean {
  const b = s.boards[seat];
  return s.result.kind === 'playing' && !!b && b.left > 0 && b.solved.length < LINKS_TO_WIN;
}

/** Players who can still play. */
export const stillIn = (s: TableState) => seatsOf(s).filter((i) => canMove(s, i));

/** The puzzle ids of a level, in order. */
export const puzzlesOfLevel = (level: TableLevel): number[] => RH_PUZZLES.flatMap((p, i) => (p.level === level ? [i] : []));

export function createTable(players: number, options: TableOptions, rng: Rng): TableState {
  if (players < 1 || players > 4) throw new Error('Red Herring needs 1–4 players');
  const chosen = RH_PUZZLES.findIndex((x) => x.id === options.puzzle);
  const pool = options.level ? puzzlesOfLevel(options.level) : RH_PUZZLES.map((_, i) => i);
  const p = chosen >= 0 ? chosen : pool[Math.floor(rng() * pool.length)]!;
  // One order for everyone: the same board at the same moment.
  const order = shuffle(RH_PUZZLES[p]!.tiles.map((t) => t.w), rng);
  const boards: Board[] = Array.from({ length: players }, () => ({ order: [...order], solved: [], left: MAX_ASSUMPTIONS, tried: [], fell: [], moves: 0, note: null }));
  return { players, p, boards, turn: 0, result: { kind: 'playing' } };
}

/** Who leads: most Links solved, then most Assumptions left. */
export function leaders(s: TableState): Seat[] {
  const score = (i: number) => s.boards[i]!.solved.length * 10 + s.boards[i]!.left;
  const best = Math.max(...seatsOf(s).map(score));
  return seatsOf(s).filter((i) => score(i) === best);
}

/** Seats that fell for a Red Herring. */
export const fellFor = (s: TableState): Seat[] => seatsOf(s).filter((i) => s.boards[i]!.fell.length > 0);

function nextTurn(s: TableState, from: Seat): Seat {
  const live = stillIn(s);
  if (!live.length) return s.turn;
  const order = [...seatsOf(s).filter((i) => i > from), ...seatsOf(s).filter((i) => i <= from)];
  return order.find((i) => live.includes(i)) ?? live[0]!;
}

/** Ends the round when someone has all four Links, or no one can play on. */
function finish(s: TableState, events: GameEvent[]): TableState {
  const solver = seatsOf(s).find((i) => s.boards[i]!.solved.length >= LINKS_TO_WIN);
  if (solver === undefined && stillIn(s).length) return s;
  const winners = solver !== undefined ? [solver] : leaders(s);
  events.push({ kind: 'reveal', winners, fell: fellFor(s) });
  return { ...s, result: { kind: 'won', winners } };
}

export function applyTable(state: TableState, seat: Seat, move: TableMove): Transition<TableState> {
  if (state.result.kind !== 'playing') throw new Error('The round is over.');
  if (!canMove(state, seat)) throw new Error('You are not playing right now.');
  const board = state.boards[seat]!;
  const words = Array.isArray(move?.words) ? move.words : [];
  const pick = new Set(words);
  if (pick.size !== 4 || words.some((w) => !board.order.includes(w))) throw new Error('Pick four words on your board.');
  const puzzle = puzzleOf(state);
  const events: GameEvent[] = [];
  const set = (b: Board): TableState => ({ ...state, boards: state.boards.map((x, i) => (i === seat ? b : x)) });
  const link = puzzle.links.findIndex((l) => l.words.every((w) => pick.has(w)));
  if (link >= 0) {
    events.push({ kind: 'link', seat });
    let s = set({ ...board, order: board.order.filter((w) => !pick.has(w)), solved: [...board.solved, link], moves: board.moves + 1, note: { kind: 'link', link } });
    s = finish(s, events);
    return { state: { ...s, turn: nextTurn(s, seat) }, events };
  }
  const key = keyOf(words);
  if (board.tried.includes(key)) return { state: set({ ...board, moves: board.moves + 1, note: { kind: 'repeat' } }), events: [{ kind: 'repeat', seat }] };
  const bait = puzzle.baits.findIndex((b) => b.words.every((w) => pick.has(w)));
  const match = maxLinkOverlap(puzzle, board.solved, words);
  const note: TableNote = bait >= 0 ? { kind: 'bait', bait } : match === 3 ? { kind: 'close', match } : { kind: 'miss', match };
  // Events reach every phone, so a wrong four is only ever a "miss" here; the detail is in the private note.
  events.push({ kind: 'miss', seat });
  const left = board.left - 1;
  if (left === 0) events.push({ kind: 'out', seat });
  let s = set({
    ...board,
    left,
    tried: [...board.tried, key],
    fell: bait >= 0 && !board.fell.includes(bait) ? [...board.fell, bait] : board.fell,
    moves: board.moves + 1,
    note,
  });
  s = finish(s, events);
  return { state: { ...s, turn: nextTurn(s, seat) }, events };
}

/**
 * What `seat` may see. Others' boards keep only the count of Links solved and the
 * Assumptions left. Everything opens when the round is over.
 */
export function redactTable(state: TableState, seat: Seat | null, over: boolean): TableState {
  if (over || state.result.kind !== 'playing') return state;
  return {
    ...state,
    boards: state.boards.map((b, i) =>
      i === seat ? b : { order: [], solved: b.solved.map(() => -1), left: b.left, tried: [], fell: [], moves: 0, note: null },
    ),
  };
}

/** The computer solves its next Link some of the time, falls for the bait sometimes, or guesses. */
export function chooseTable(s: TableState, seat: Seat, level: AiLevel, rng: Rng): TableMove {
  const puzzle = puzzleOf(s);
  const b = s.boards[seat]!;
  const open = puzzle.links.map((l, i) => ({ l, i })).filter(({ i }) => !b.solved.includes(i));
  const roll = rng();
  if (open.length && roll < ACCURACY[level] * 0.55) return { kind: 'commit', words: open[0]!.l.words };
  const bait = puzzle.baits.find((x) => x.words.every((w) => b.order.includes(w)));
  if (bait && roll < ACCURACY[level] * 0.55 + 0.2) return { kind: 'commit', words: bait.words };
  return { kind: 'commit', words: shuffle(b.order, rng).slice(0, 4) };
}

export const redHerringTableRules: GameRules<TableState, TableMove, TableOptions> = {
  id: 'redherring',
  minPlayers: 1,
  maxPlayers: 4,
  setup: (players, options, rng) => createTable(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind !== 'playing' ? null : canMove(s, s.turn) ? s.turn : (stillIn(s)[0] ?? null)),
  canMove,
  legalMoves: (s, seat) => {
    if (!canMove(s, seat)) return [];
    const b = s.boards[seat]!;
    return puzzleOf(s).links.filter((_, i) => !b.solved.includes(i)).map((l) => ({ kind: 'commit' as const, words: l.words }));
  },
  applyMove: (s, seat, move) => applyTable(s, seat, move),
  // There is no clock in Table mode.
  onTimeout: (s) => ({ state: s, events: [] }),
  status: (s) => s.result,
  chooseMove: chooseTable,
};

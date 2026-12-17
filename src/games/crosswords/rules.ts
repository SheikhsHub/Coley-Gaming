/**
 * Crosswise, 1–4 players: one crossword, everyone racing to fill it.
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
import type { CrossMode } from '../options';

/** Points a letter for a right answer; a wrong check costs half. */
export const LETTER_POINTS = 10;
/** Marks a word that was revealed for nobody. */
export const REVEALED = -1;

export interface CrossOptions {
  /** A puzzle id, or 'random'. */
  puzzle?: string;
  /** 'shared' (one board) or 'duel15' / 'duel20' (same puzzle independently on a 15- or 20-min clock). */
  mode?: CrossMode;
}

export interface CrossState {
  players: number;
  p: number;
  mode?: CrossMode;
  /** Per entry (shared mode): null open, REVEALED, or the seat that solved it. */
  solved: (Seat | null)[];
  /** Per-seat independent solved flags (Head-to-Head duel mode). */
  boards?: boolean[][];
  /** Public word count per seat in Head-to-Head mode (remains visible when opponent boards are redacted). */
  solvedCounts?: number[];
  /** Seats in the order they completed the entire puzzle (Head-to-Head tie-breaker). */
  finishedOrder?: Seat[];
  /** Players sitting out after a wrong check (shared mode). */
  locked: Seat[];
  /** Players who passed since the last word fell or was tried (shared mode). */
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

export const isDuelMode = (s: Pick<CrossState, 'mode'>): boolean => s.mode === 'duel15' || s.mode === 'duel20';
export const duelDurationMs = (mode: CrossMode | undefined): number | undefined =>
  mode === 'duel15' ? 15 * 60 * 1000 : mode === 'duel20' ? 20 * 60 * 1000 : undefined;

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
export const seatSolvedCount = (s: Pick<CrossState, 'mode' | 'boards' | 'solvedCounts' | 'solved'>, seat: Seat): number => {
  if (isDuelMode(s)) return s.solvedCounts?.[seat] ?? s.boards?.[seat]?.filter(Boolean).length ?? 0;
  return s.solved.filter((x) => x === seat).length;
};
/** Changes whenever a word falls in shared mode, so a stale check is refused. */
export const atOf = (s: Pick<CrossState, 'solved' | 'mode'>) => (isDuelMode(s) ? 'duel' : `${s.solved.length - openCount(s)}`);
/** Only letters and digits go in the grid. */
export const clean = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Letters showing on the grid for a specific seat (in duel mode) or shared board. Key is y * 1000 + x. */
export function shownLetters(s: Pick<CrossState, 'p' | 'solved' | 'mode' | 'boards'>, seat?: Seat): Map<number, string> {
  const shown = new Map<number, string>();
  const board = isDuelMode(s) && seat !== undefined ? s.boards?.[seat] : undefined;
  entriesOf(puzzleOf(s)).forEach((e, i) => {
    const isSolved = board ? Boolean(board[i]) : s.solved[i] !== null;
    if (!isSolved) return;
    cellsOf(e).forEach(([x, y], k) => shown.set(y * 1000 + x, e.answer[k]!));
  });
  return shown;
}

/** Redacts opponent private boards during a Head-to-Head duel while keeping live word counts and scores public. */
export function redactCross(s: CrossState, seat: Seat | null, over: boolean): CrossState {
  if (!isDuelMode(s) || over || !s.boards) return s;
  const empty = s.solved.map(() => false);
  return {
    ...s,
    boards: s.boards.map((b, i) => (i === seat ? b : empty)),
  };
}

/** How many of an entry's squares are already showing. */
function showing(s: CrossState, i: number, seat?: Seat): number {
  const shown = shownLetters(s, seat);
  const e = entriesOf(puzzleOf(s))[i]!;
  return cellsOf(e).filter(([x, y]) => shown.has(y * 1000 + x)).length;
}

export function createState(players: number, options: CrossOptions, rng: Rng): CrossState {
  if (players < 1 || players > 4) throw new Error('Crosswise needs 1–4 players');
  const chosen = CROSS_PUZZLES.findIndex((p) => p.id === options.puzzle);
  const p = chosen >= 0 ? chosen : Math.floor(rng() * CROSS_PUZZLES.length);
  const seats = Array.from({ length: players }, (_, i) => i);
  const entryCount = CROSS_PUZZLES[p]!.entries.length;
  const mode: CrossMode = options.mode === 'duel15' || options.mode === 'duel20' ? options.mode : 'shared';
  const duel = mode !== 'shared';
  return {
    players,
    p,
    mode,
    solved: Array(entryCount).fill(null),
    ...(duel
      ? {
          boards: seats.map(() => Array(entryCount).fill(false)),
          solvedCounts: seats.map(() => 0),
          finishedOrder: [],
        }
      : {}),
    locked: [],
    passed: [],
    turn: 0,
    scores: seats.map(() => 0),
    result: { kind: 'playing' },
  };
}

const seatsOf = (s: CrossState) => Array.from({ length: s.players }, (_, i) => i);
const eligible = (s: CrossState) => {
  if (isDuelMode(s)) {
    const total = s.solved.length;
    return seatsOf(s).filter((i) => seatSolvedCount(s, i) < total);
  }
  return seatsOf(s).filter((i) => !s.locked.includes(i));
};

function nextTurn(s: CrossState, from: Seat): Seat {
  const el = eligible(s);
  if (!el.length) return s.turn;
  const order = [...seatsOf(s).filter((i) => i > from), ...seatsOf(s).filter((i) => i <= from)];
  return order.find((i) => el.includes(i)) ?? el[0]!;
}

/** Ends a Head-to-Head duel: most words solved wins, then highest score, then earliest finish. */
function settleDuel(s: CrossState, events: GameEvent[]): CrossState {
  const counts = seatsOf(s).map((i) => seatSolvedCount(s, i));
  const bestWords = Math.max(...counts);
  const topWords = seatsOf(s).filter((i) => counts[i] === bestWords);
  const bestScore = Math.max(...topWords.map((i) => s.scores[i]!));
  const topScore = topWords.filter((i) => s.scores[i] === bestScore);
  const finishOrder = s.finishedOrder ?? [];
  const earliest = topScore.find((i) => finishOrder.includes(i));
  const winners =
    topScore.length > 1 && earliest !== undefined
      ? [topScore.reduce((a, b) => (finishOrder.indexOf(a) < finishOrder.indexOf(b) ? a : b))]
      : topScore;
  events.push({ kind: 'win', winners });
  return { ...s, result: { kind: 'won', winners } };
}

/** Ends the game once every word is in (or every player finished in duel mode). */
function settle(s: CrossState, events: GameEvent[]): CrossState {
  if (isDuelMode(s)) {
    const total = s.solved.length;
    if (seatsOf(s).some((i) => seatSolvedCount(s, i) < total)) return s;
    return settleDuel(s, events);
  }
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
  if (isDuelMode(s)) {
    const board = s.boards?.[seat] ?? [];
    return board.flatMap((done, e) => (!done ? [{ kind: 'word' as const, e, text: entries[e]!.answer, at }] : []));
  }
  return [{ kind: 'pass', at }, ...s.solved.flatMap((x, e) => (x === null ? [{ kind: 'word' as const, e, text: entries[e]!.answer, at }] : []))];
}

export function applyMove(state: CrossState, seat: Seat, move: CrossMove): Transition<CrossState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error('You sit this one out.');
  const duel = isDuelMode(state);
  if (!duel && move?.at !== undefined && move.at !== atOf(state)) throw new Error('Too late: the board has changed.');
  const events: GameEvent[] = [];

  if (move?.kind === 'pass') {
    if (duel) return { state, events };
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
  if (!Number.isInteger(e) || e < 0 || e >= entries.length) throw new Error('Pick a clue that is still open.');

  if (duel) {
    const boards = (state.boards ?? seatsOf(state).map(() => entries.map(() => false))).map((b) => b.slice());
    if (boards[seat]![e]) throw new Error('You already solved that clue.');
    const answer = entries[e]!.answer;
    const text = clean(String(move.text ?? ''));
    if (text.length !== answer.length) throw new Error(`Fill all ${answer.length} squares first.`);
    const worth = answer.length * LETTER_POINTS;

    if (text === answer) {
      events.push({ kind: 'found', seat, e });
      boards[seat]![e] = true;
      const scores = state.scores.map((x, i) => (i === seat ? x + worth : x));
      const solvedCounts = boards.map((b) => b.filter(Boolean).length);
      const finishedOrder = [...(state.finishedOrder ?? [])];
      if (solvedCounts[seat] === entries.length && !finishedOrder.includes(seat)) finishedOrder.push(seat);
      const next = settle({ ...state, boards, solvedCounts, finishedOrder, scores }, events);
      return { state: next, events };
    }
    events.push({ kind: 'miss', seat, e });
    const scores = state.scores.map((x, i) => (i === seat ? x - worth / 2 : x));
    return { state: { ...state, scores }, events };
  }

  if (state.solved[e] !== null) throw new Error('Pick a clue that is still open.');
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

/** Time is up: in Head-to-Head duel mode, settle immediately; in shared mode, reveal one word. */
export function onTimeout(state: CrossState): Transition<CrossState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  if (isDuelMode(state)) {
    return { state: settleDuel(state, events), events };
  }
  const r = reveal(state, events);
  return { state: { ...r, turn: nextTurn(r, state.turn) }, events };
}

/** The computer solves the word with the most letters showing some of the time. */
export function chooseMove(s: CrossState, seat: Seat, level: AiLevel, rng: Rng): CrossMove {
  const at = atOf(s);
  const entries = entriesOf(puzzleOf(s));
  const open = isDuelMode(s)
    ? (s.boards?.[seat] ?? []).flatMap((done, i) => (!done ? [i] : []))
    : s.solved.flatMap((x, i) => (x === null ? [i] : []));
  if (!open.length) return { kind: 'pass', at };
  const roll = rng();
  const sharp = ACCURACY[level] * 0.7;
  if (roll < sharp) {
    const best = [...open].sort((a, b) => showing(s, b, seat) - showing(s, a, seat))[0]!;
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
  currentSeat: (s) => (s.result.kind !== 'playing' ? null : isDuelMode(s) ? (eligible(s)[0] ?? null) : eligible(s).includes(s.turn) ? s.turn : (eligible(s)[0] ?? null)),
  canMove,
  // Shared: one clock per word. Head-to-Head: one 15- or 20-minute match clock.
  turnKey: (s) => atOf(s),
  turnMs: (s) => duelDurationMs(s.mode),
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

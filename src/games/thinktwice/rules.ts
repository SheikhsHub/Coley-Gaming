/**
 * Think Twice, 2–4 players.
 *
 * One observation or trick puzzle at a time, usually a picture. Everyone may type
 * one answer while the clock runs:
 * - First right answer scores the puzzle's value (100, 200 or 300).
 * - Wrong: lose half the value and sit out the rest of that puzzle.
 * - "Pass" gives up on the puzzle. When everyone still in has passed or missed,
 *   or the clock runs out, the answer is shown and nobody scores.
 * Puzzles get harder through the match; the last one is worth double. A tie at
 * the end goes to sudden-death puzzles for the tied leaders.
 */
import { ACCURACY } from '../../engine/computer';
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { bank, type Puzzle } from './bank.js';
import { editDistance, norm } from '../answers';

/** Numbers under each tile of the split-word puzzles, so the answer buttons can name a tile without showing its letters. */
const TILE_RECT = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g;
function numberTiles(svg: string): string {
  if (!svg) return svg;
  const labels = [...svg.matchAll(TILE_RECT)]
    .map(([, x, y, w, h], i) => `<text x="${Number(x) + Number(w) / 2}" y="${Number(y) + Number(h) + 42}" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="34" fill="#475569">${i + 1}</text>`)
    .join('');
  return svg.replace(/<\/svg>$/, `${labels}</svg>`);
}
export const PUZZLES: Puzzle[] = bank.map((p) => (p.mechanic.startsWith('split word') ? { ...p, art: numberTiles(p.art), reveal: numberTiles(p.reveal) } : p));
import { THINK_COUNTS as PUZZLE_COUNTS } from '../options';
export { PUZZLE_COUNTS };
export const VALUE = [0, 100, 200, 300] as const;


export interface ThinkOptions {
  puzzles?: number;
}

export interface Miss {
  seat: Seat;
  guess: string;
}

export interface ThinkResult {
  puzzle: number;
  winner: Seat | null;
  gain: number;
  misses: Miss[];
  penalty: number;
  sudden: boolean;
  last: boolean;
}

export interface ThinkState {
  players: number;
  deck: number[];
  total: number;
  idx: number;
  inPlay: Seat[];
  out: Seat[];
  passed: Seat[];
  misses: Miss[];
  scores: number[];
  last: ThinkResult | null;
  result: GameStatus;
}

/** `at` names the puzzle the move was made on, so a late tap never lands on the next one. */
export type ThinkMove = { kind: 'answer'; text: string; at?: number } | { kind: 'pass'; at?: number };

export const puzzleOf = (s: Pick<ThinkState, 'deck' | 'idx'>): Puzzle => PUZZLES[s.deck[s.idx]!]!;
export const isSudden = (s: Pick<ThinkState, 'idx' | 'total'>) => s.idx >= s.total;
export const isLast = (s: Pick<ThinkState, 'idx' | 'total'>) => s.idx === s.total - 1;
export const valueOf = (s: ThinkState) => VALUE[puzzleOf(s).difficulty] * (isLast(s) ? 2 : 1);

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
/** norm, with number words turned into digits ("three" → "3"). */
const clean = (t: string) =>
  norm(t)
    .split(' ')
    .map((w) => (NUMBERS.includes(w) ? String(NUMBERS.indexOf(w)) : w))
    .join(' ');

export function accepted(p: Puzzle): string[] {
  return [...new Set([p.answer, ...p.aliases].map(clean).filter(Boolean))];
}

/** Forgiving check: exact, a small typo on longer answers, a bare number for "75 cents", or a key phrase. */
export interface Choice {
  label: string;
  /** What a tap sends as the answer. */
  value: string;
}

const plain = (...xs: string[]): Choice[] => xs.map((x) => ({ label: x, value: x }));
const numbered = (word: string, n: number): Choice[] => Array.from({ length: n }, (_, i) => ({ label: `${word} ${i + 1}`, value: String(i + 1) }));
const DIRECTIONS = plain('Up', 'Up-right', 'Right', 'Down-right', 'Down', 'Down-left', 'Left', 'Up-left');
const COMPASS = plain('North', 'East', 'South', 'West');
const AB_EQUAL = plain('A', 'B', 'Equal');
/** Answers to the five sign puzzles; each one's choices are all five. */
const SIGN_ANSWERS = PUZZLES.filter((q) => q.mechanic.startsWith('sign mismatch')).map((q) => q.answer);
const WHATS_WRONG: Record<string, string[]> = {
  'checkout contradiction': ['$9 should be $6', 'It should cost $3', 'Nothing is wrong'],
  'quiet room': ['Speaker volume', 'The sign is upside down', 'Nothing is wrong'],
  'shipping orientation': ['Arrow points down', 'The box is too big', 'Nothing is wrong'],
  'elevator direction': ['Up-only direction', 'The floor number', 'Nothing'],
  'museum exhibit': ['Finger touches exhibit', 'The exhibit is missing', 'Nothing is wrong'],
};

/** One button per tile, named by the number printed under it (never by its letters). */
function tiles(p: Puzzle): Choice[] {
  const n = [...p.art.matchAll(TILE_RECT)].length;
  return Array.from({ length: n }, (_, i) => ({ label: `Tile ${i + 1}`, value: `Tile ${i + 1}` }));
}

/**
 * Puzzles with a short list of possible answers are answered by tapping, not typing.
 * Returns null for puzzles that need a typed answer (numbers, phrases, grid cells).
 */
export function choicesOf(p: Puzzle): Choice[] | null {
  const kind = p.mechanic.replace(/\s*\d+$/, '');
  if (kind === 'sign mismatch') return plain(...SIGN_ANSWERS);
  const wrong = WHATS_WRONG[kind];
  if (wrong) return plain(...wrong);
  if (/^(yes|no)$/i.test(p.answer)) return plain('Yes', 'No');
  switch (kind) {
    case 'shadow direction':
    case 'sudden literal direction':
      return plain('Left', 'Right');
    case 'rotation':
    case 'angle sequence':
      return DIRECTIONS;
    case 'embedded direction':
      return plain('North', 'South', 'East', 'West', 'Up', 'Down');
    case 'alternating outlines':
      return plain('Circle', 'Square', 'Triangle', 'Diamond', 'Star');
    case 'arrow length illusion':
    case 'relative circle size':
    case 'perspective rectangle':
      return AB_EQUAL;
    case 'orientation size':
      return plain('Larger', 'Smaller', 'Same size');
    case 'parallel line illusion':
      return plain('Converge', 'Diverge', 'Parallel');
    case 'equal direction':
      return plain('Blue', 'Yellow', 'Neither');
    case 'missing path':
      return plain('Red', 'Blue');
    case 'upside-down letter':
      return plain('A', 'V', 'T', 'L', 'X');
    case 'split word':
      return tiles(p);
    case 'lane traffic':
      return numbered('Car', 3);
    case 'restaurant seating':
      return numbered('Table', 3);
    case 'park leash rule':
      return numbered('Owner', 3);
    case 'mailbox sequence':
      return numbered('Box', 4);
    case 'birthday candles':
      return numbered('Group', 4);
    case 'scoreboard reading':
      return plain('Player 1', 'Player 2', 'Player 3', 'Player 4');
    case 'photo composition':
      return ['1st', '2nd', '3rd', '4th'].map((label, i) => ({ label: `${label} from left`, value: String(i + 1) }));
    case 'matching pairs':
      return plain('1 and 2', '3 and 4', '5 and 6');
    case 'gift wrapping':
      return plain('A', 'B', 'C', 'D');
    case 'outdoor checklist':
      return plain('Hat', 'Coat', 'Boots');
    case 'recycling sorter':
      return plain('Blue circle', 'Yellow square', 'Blue square');
    case 'bike lane':
      return plain('Bicycle', 'Car');
    case 'stockroom weight':
      return plain('20 kg item', '5 kg item');
    case 'floor plan direction':
    case 'sudden compass':
      return COMPASS;
    case 'sudden adjacency':
      return plain('Left yellow rectangle', 'Middle blue rectangle', 'Right green rectangle');
    case 'sudden position':
      return plain('7', '8');
    default:
      return null;
  }
}

export function isRight(p: Puzzle, text: string): boolean {
  const g = clean(text);
  // A tapped choice must be exactly right: "Up-left" is not "left".
  if (choicesOf(p)) return accepted(p).includes(g);
  if (!g || / or /.test(` ${g} `)) return false;
  return accepted(p).some((a) => {
    if (g === a || g.replace(/ /g, '') === a.replace(/ /g, '')) return true;
    if (/^\d+$/.test(g) && a.split(' ')[0] === g && !/\d/.test(a.split(' ').slice(1).join(' '))) return true;
    if (a.length >= 5 && !/\d/.test(a) && editDistance(g, a) <= (a.length >= 9 ? 2 : 1)) return true;
    return a.length >= 4 && g.split(' ').length <= a.split(' ').length + 4 && ` ${g} `.includes(` ${a} `);
  });
}

/** Main puzzles easiest first; then sudden-death puzzles. */
function buildDeck(total: number, rng: Rng): number[] {
  const seen = new Set<string>();
  const main = shuffle(
    PUZZLES.map((_, i) => i).filter((i) => !PUZZLES[i]!.sudden),
    rng,
  ).filter((i) => {
    // Most question types come in sets of five near-twins: keep one of each. Rebus,
    // literal-reading and common-sense puzzles share a type but are all different.
    const q = PUZZLES[i]!;
    const key = [2, 4, 6].includes(q.cat) ? q.id : `${q.cat} ${q.mechanic.replace(/\s*\d+$/, '')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const easy = main.filter((i) => PUZZLES[i]!.difficulty === 1);
  const mid = main.filter((i) => PUZZLES[i]!.difficulty === 2);
  const hard = main.filter((i) => PUZZLES[i]!.difficulty === 3);
  const third = Math.round(total / 3);
  const match = [...easy.slice(0, third), ...mid.slice(0, total - 2 * third), ...hard.slice(0, third)];
  const sudden = shuffle(
    PUZZLES.map((_, i) => i).filter((i) => PUZZLES[i]!.sudden),
    rng,
  );
  return [...match, ...sudden];
}

export function createState(players: number, options: ThinkOptions, rng: Rng): ThinkState {
  if (players < 2 || players > 4) throw new Error('Think Twice needs 2–4 players');
  const total = PUZZLE_COUNTS.includes(options.puzzles as (typeof PUZZLE_COUNTS)[number]) ? options.puzzles! : 8;
  const seats = Array.from({ length: players }, (_, i) => i);
  return { players, deck: buildDeck(total, rng), total, idx: 0, inPlay: seats, out: [], passed: [], misses: [], scores: seats.map(() => 0), last: null, result: { kind: 'playing' } };
}

const waiting = (s: ThinkState) => s.inPlay.filter((i) => !s.out.includes(i) && !s.passed.includes(i));

function leaders(scores: number[], among: Seat[]): Seat[] {
  const best = Math.max(...among.map((i) => scores[i]!));
  return among.filter((i) => scores[i] === best);
}

function finish(s: ThinkState, winner: Seat | null, gain: number, events: GameEvent[]): ThinkState {
  const p = puzzleOf(s);
  const scores = s.scores.map((n, i) => (i === winner ? n + gain : n));
  const last: ThinkResult = { puzzle: s.deck[s.idx]!, winner, gain, misses: s.misses, penalty: valueOf(s) / 2, sudden: isSudden(s), last: isLast(s) };
  events.push({ kind: 'solved', seat: winner ?? undefined, answer: p.answer });
  const idx = s.idx + 1;
  const base: ThinkState = { ...s, scores, last, idx, out: [], passed: [], misses: [] };
  if (idx >= s.total) {
    const pool = idx > s.total ? s.inPlay : s.inPlay.map((_, i) => i);
    const top = leaders(scores, pool);
    if (top.length === 1 || idx >= s.deck.length) {
      events.push({ kind: 'win', winners: top });
      return { ...base, idx: s.idx, result: { kind: 'won', winners: top } };
    }
    if (idx === s.total) events.push({ kind: 'sudden', seats: top });
    return { ...base, inPlay: top };
  }
  return base;
}

export function canMove(s: ThinkState, seat: Seat): boolean {
  return s.result.kind === 'playing' && waiting(s).includes(seat);
}

export function legalMoves(s: ThinkState, seat: Seat): ThinkMove[] {
  return canMove(s, seat) ? [{ kind: 'pass', at: s.idx }, { kind: 'answer', text: puzzleOf(s).answer, at: s.idx }] : [];
}

export function applyMove(state: ThinkState, seat: Seat, move: ThinkMove): Transition<ThinkState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!canMove(state, seat)) throw new Error(state.out.includes(seat) ? 'You are out for this puzzle.' : 'Wait for the next puzzle.');
  if (move?.at !== undefined && move.at !== state.idx) throw new Error('Too late: that one has moved on.');
  const events: GameEvent[] = [];
  if (move?.kind === 'pass') {
    const s = { ...state, passed: [...state.passed, seat] };
    events.push({ kind: 'pass', seat });
    return { state: waiting(s).length === 0 ? finish(s, null, 0, events) : s, events };
  }
  if (move?.kind !== 'answer' || typeof move.text !== 'string' || !move.text.trim()) throw new Error('Type an answer.');
  const text = move.text.trim().slice(0, 80);
  const value = valueOf(state);
  if (isRight(puzzleOf(state), text)) return { state: finish(state, seat, value, events), events };
  const s: ThinkState = { ...state, scores: state.scores.map((n, i) => (i === seat ? n - value / 2 : n)), out: [...state.out, seat], misses: [...state.misses, { seat, guess: text }] };
  events.push({ kind: 'miss', seat, guess: text });
  return { state: waiting(s).length === 0 ? finish(s, null, 0, events) : s, events };
}

/** Time is up: show the answer, nobody scores. */
export function onTimeout(state: ThinkState): Transition<ThinkState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  return { state: finish(state, null, 0, events), events };
}

/** The computer spots it sometimes, less often on harder puzzles. */
export function chooseMove(s: ThinkState, _seat: Seat, level: AiLevel, rng: Rng): ThinkMove {
  const d = puzzleOf(s).difficulty;
  const odds = ACCURACY[level] - (d - 1) * 0.09;
  return rng() < odds ? { kind: 'answer', text: puzzleOf(s).answer, at: s.idx } : { kind: 'pass', at: s.idx };
}

export const thinkRules: GameRules<ThinkState, ThinkMove, ThinkOptions> = {
  id: 'thinktwice',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? (waiting(s)[0] ?? null) : null),
  canMove,
  turnKey: (s) => String(s.idx),
  legalMoves,
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

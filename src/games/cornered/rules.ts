/**
 * Cornered rules (brief §6.6): the classic corner-touching tile game.
 *
 * 20×20 board, four colours of 21 pieces each (89 squares per colour).
 * With 4 players each plays one colour; with 2 players each plays two
 * colours (the classic two-player rule); with 3 players three colours are
 * used. Colour 0 starts top-left, then clockwise.
 *
 * A colour's first piece covers its corner. Every later piece must touch a
 * piece of the same colour at a corner and never along a side. A colour with
 * no legal move is out. Score: squares left unplaced; lowest wins.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt } from '../../engine/rng';

export const SIZE = 20;
type Cell = readonly [number, number];

/** The 21 pieces, smallest first. */
export const PIECES: readonly (readonly Cell[])[] = [
  [[0, 0]],
  [[0, 0], [0, 1]],
  [[0, 0], [0, 1], [0, 2]],
  [[0, 0], [1, 0], [1, 1]],
  [[0, 0], [0, 1], [0, 2], [0, 3]],
  [[0, 0], [1, 0], [2, 0], [2, 1]],
  [[0, 0], [0, 1], [0, 2], [1, 1]],
  [[0, 1], [0, 2], [1, 0], [1, 1]],
  [[0, 0], [0, 1], [1, 0], [1, 1]],
  [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
  [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1]],
  [[0, 0], [1, 0], [2, 0], [3, 0], [1, 1]],
  [[0, 1], [1, 1], [2, 1], [2, 0], [3, 0]],
  [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]],
  [[0, 0], [0, 2], [1, 0], [1, 1], [1, 2]],
  [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]],
  [[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]],
  [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]],
  [[0, 0], [0, 1], [1, 1], [2, 1], [2, 2]],
  [[0, 1], [0, 2], [1, 0], [1, 1], [2, 1]],
  [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
];
export const TOTAL_SQUARES = PIECES.reduce((n, p) => n + p.length, 0);

/**
 * Orientation o (0–7): flip left-right if o ≥ 4, then rotate clockwise
 * (o % 4) times. Cells are shifted so the top-left is (0,0) and sorted.
 */
export function orient(piece: number, o: number): Cell[] {
  let cells = PIECES[piece]!.map(([r, c]) => [r, o >= 4 ? -c : c] as [number, number]);
  for (let k = 0; k < o % 4; k++) cells = cells.map(([r, c]) => [c, -r]);
  const minR = Math.min(...cells.map((x) => x[0]));
  const minC = Math.min(...cells.map((x) => x[1]));
  return cells.map(([r, c]) => [r - minR, c - minC] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
const ORIENTS: Cell[][][] = PIECES.map((_, p) => Array.from({ length: 8 }, (_, o) => orient(p, o)));
export const orientation = (piece: number, o: number): Cell[] => ORIENTS[piece]![o]!;
/** Rotating clockwise keeps the flip; flipping mirrors the current shape. */
export const rotateCw = (o: number) => (o >= 4 ? 4 + ((o + 1) % 4) : (o + 1) % 4);
export const flip = (o: number) => (o >= 4 ? (8 - o) % 4 : (4 - o) % 4 + 4);

export interface PlaceMove {
  kind: 'place';
  piece: number;
  orient: number;
  row: number;
  col: number;
}
export type CorneredMove = PlaceMove;

export interface CorneredState {
  board: (number | null)[];
  /** Colours in play (2 players → 4 colours, 3 → 3, 4 → 4). */
  colours: number;
  /** Seat that controls each colour. */
  seatOf: Seat[];
  /** remaining[colour][piece] = still in hand. */
  remaining: boolean[][];
  /** Colours with no legal move left. */
  out: boolean[];
  turn: number;
  lastMove: { colour: number; cells: number[] } | null;
  moves: number;
  result: GameStatus;
}

export const CORNERS: readonly Cell[] = [
  [0, 0],
  [0, SIZE - 1],
  [SIZE - 1, SIZE - 1],
  [SIZE - 1, 0],
];

export function createState(players: number): CorneredState {
  const colours = players === 2 ? 4 : players;
  const seatOf = Array.from({ length: colours }, (_, c) => (players === 2 ? c % 2 : c));
  return {
    board: Array(SIZE * SIZE).fill(null),
    colours,
    seatOf,
    remaining: Array.from({ length: colours }, () => PIECES.map(() => true)),
    out: Array(colours).fill(false),
    turn: 0,
    lastMove: null,
    moves: 0,
    result: { kind: 'playing' },
  };
}

export const idx = (r: number, c: number) => r * SIZE + c;
const inside = (r: number, c: number) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;
const SIDES: Cell[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGS: Cell[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

export function cellsOf(m: PlaceMove): number[] {
  return orientation(m.piece, m.orient).map(([r, c]) => idx(m.row + r, m.col + c));
}

export function isFirstMove(s: CorneredState, colour: number): boolean {
  return s.remaining[colour]!.every(Boolean);
}

/** Why a placement is not allowed, or null if it is. Used for teaching. */
export function whyIllegal(s: CorneredState, colour: number, m: PlaceMove): string | null {
  if (!s.remaining[colour]?.[m.piece]) return 'That piece is already on the board.';
  const shape = orientation(m.piece, m.orient);
  const cells = shape.map(([r, c]) => [m.row + r, m.col + c] as const);
  if (cells.some(([r, c]) => !inside(r, c))) return 'The piece hangs off the board.';
  if (cells.some(([r, c]) => s.board[idx(r, c)] !== null)) return 'The piece covers a square that is already taken.';
  if (cells.some(([r, c]) => SIDES.some(([dr, dc]) => inside(r + dr, c + dc) && s.board[idx(r + dr, c + dc)] === colour)))
    return 'It touches your own colour along a side. Your pieces may only touch at corners.';
  if (isFirstMove(s, colour)) {
    const [cr, cc] = CORNERS[colour]!;
    return cells.some(([r, c]) => r === cr && c === cc) ? null : 'Your first piece must cover your corner square.';
  }
  const touches = cells.some(([r, c]) => DIAGS.some(([dr, dc]) => inside(r + dr, c + dc) && s.board[idx(r + dr, c + dc)] === colour));
  return touches ? null : 'It must touch one of your own pieces at a corner.';
}

/** Empty squares a new piece of this colour could grow from. */
export function anchors(s: CorneredState, colour: number): number[] {
  if (isFirstMove(s, colour)) {
    const [r, c] = CORNERS[colour]!;
    return s.board[idx(r, c)] === null ? [idx(r, c)] : [];
  }
  const out: number[] = [];
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) {
      if (s.board[idx(r, c)] !== null) continue;
      if (SIDES.some(([dr, dc]) => inside(r + dr, c + dc) && s.board[idx(r + dr, c + dc)] === colour)) continue;
      if (DIAGS.some(([dr, dc]) => inside(r + dr, c + dc) && s.board[idx(r + dr, c + dc)] === colour)) out.push(idx(r, c));
    }
  return out;
}

/** Every distinct legal placement for a colour (optionally stop after the first). */
export function placements(s: CorneredState, colour: number, firstOnly = false, pieces?: number[]): PlaceMove[] {
  const out: PlaceMove[] = [];
  const seen = new Set<string>();
  const anc = anchors(s, colour);
  if (!anc.length) return out;
  const list = pieces ?? PIECES.map((_, i) => i);
  for (const piece of list) {
    if (!s.remaining[colour]![piece]) continue;
    for (let o = 0; o < 8; o++) {
      const shape = orientation(piece, o);
      for (const a of anc) {
        const ar = Math.floor(a / SIZE);
        const ac = a % SIZE;
        for (const [pr, pc] of shape) {
          const m: PlaceMove = { kind: 'place', piece, orient: o, row: ar - pr, col: ac - pc };
          const key = `${piece}:${cellsOf(m).sort((x, y) => x - y).join(',')}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (whyIllegal(s, colour, m) === null) {
            out.push(m);
            if (firstOnly) return out;
          }
        }
      }
    }
  }
  return out;
}

export function hasMove(s: CorneredState, colour: number): boolean {
  return placements(s, colour, true).length > 0;
}

export function squaresLeft(s: CorneredState, colour: number): number {
  return s.remaining[colour]!.reduce((n, left, p) => n + (left ? PIECES[p]!.length : 0), 0);
}

/** Squares left per seat (a seat with two colours adds both). */
export function seatScores(s: CorneredState): number[] {
  const seats = Math.max(...s.seatOf) + 1;
  const out = Array(seats).fill(0);
  for (let c = 0; c < s.colours; c++) out[s.seatOf[c]!] += squaresLeft(s, c);
  return out;
}

function finishOrAdvance(s: CorneredState, events: GameEvent[]): CorneredState {
  const out = s.out.slice();
  let turn = s.turn;
  for (let k = 0; k < s.colours; k++) {
    turn = (turn + 1) % s.colours;
    if (out[turn]) continue;
    if (s.remaining[turn]!.some(Boolean) && hasMove(s, turn)) return { ...s, out, turn };
    out[turn] = true;
    events.push({ kind: 'out', seat: s.seatOf[turn]!, colour: turn });
  }
  const scores = seatScores(s);
  const best = Math.min(...scores);
  const winners = scores.flatMap((v, i) => (v === best ? [i] : []));
  const result: GameStatus = winners.length === scores.length ? { kind: 'draw' } : { kind: 'won', winners };
  events.push(result.kind === 'won' ? { kind: 'win', seats: winners } : { kind: 'draw' });
  return { ...s, out, result };
}

export function legalMoves(s: CorneredState, seat: Seat): CorneredMove[] {
  if (s.result.kind !== 'playing' || s.seatOf[s.turn] !== seat) return [];
  return placements(s, s.turn);
}

export function applyMove(s: CorneredState, seat: Seat, m: CorneredMove): Transition<CorneredState> {
  if (s.result.kind !== 'playing' || s.seatOf[s.turn] !== seat) throw new Error('Not your turn');
  const why = whyIllegal(s, s.turn, m);
  if (why) throw new Error(why);
  const board = s.board.slice();
  const cells = cellsOf(m);
  for (const i of cells) board[i] = s.turn;
  const remaining = s.remaining.map((r, c) => (c === s.turn ? r.map((v, p) => (p === m.piece ? false : v)) : r));
  const events: GameEvent[] = [{ kind: 'move', seat, colour: s.turn, cells }];
  const placed = { ...s, board, remaining, lastMove: { colour: s.turn, cells }, moves: s.moves + 1 };
  return { state: finishOrAdvance(placed, events), events };
}

/** Time ran out: the colour loses this turn (brief §3), no piece is placed. */
export function onTimeout(s: CorneredState): Transition<CorneredState> {
  if (s.result.kind !== 'playing') return { state: s, events: [] };
  const events: GameEvent[] = [];
  return { state: finishOrAdvance(s, events), events };
}

/** New corner squares this colour would gain minus ones it takes from others. */
function evaluate(s: CorneredState, colour: number, m: PlaceMove, expert = false): number {
  const cells = cellsOf(m);
  const board = s.board.slice();
  for (const i of cells) board[i] = colour;
  const after = { ...s, board, remaining: s.remaining.map((r, c) => (c === colour ? r.map((v, p) => (p === m.piece ? false : v)) : r)) };
  const mine = anchors(after, colour).length - anchors(s, colour).length;
  let blocked = 0;
  for (let c = 0; c < s.colours; c++) {
    if (c === colour || s.out[c] || s.seatOf[c] === s.seatOf[colour]) continue;
    const set = new Set(anchors(s, c));
    blocked += cells.filter((i) => set.has(i)).length;
    if (expert) blocked += Math.max(0, set.size - anchors(after, c).length);
  }
  // Head for the middle early: distance from centre after the move.
  const centre = (SIZE - 1) / 2;
  const dist = cells.reduce((d, i) => d + Math.abs(Math.floor(i / SIZE) - centre) + Math.abs((i % SIZE) - centre), 0) / cells.length;
  const early = s.moves < s.colours * 6 ? 1 : 0.2;
  return cells.length * 4 + mine * 1.5 + blocked * 3 - dist * early;
}

export function chooseMove(s: CorneredState, seat: Seat, level: AiLevel, rng: Rng): CorneredMove {
  const colour = s.turn;
  if (level === 'simple') {
    // Simple: a random legal move, leaning towards bigger pieces.
    const sizes = [5, 4, 3, 2, 1];
    for (const size of sizes) {
      if (rng() < 0.35 && size > 1) continue;
      const pieces = PIECES.flatMap((p, i) => (p.length === size ? [i] : []));
      const moves = placements(s, colour, false, pieces);
      if (moves.length) return moves[randomInt(rng, moves.length)]!;
    }
    const all = legalMoves(s, seat);
    return all[randomInt(rng, all.length)]!;
  }
  // Challenging: big pieces first; within them, the best-scoring placement.
  const remaining = [...new Set(PIECES.flatMap((p, i) => (s.remaining[colour]![i] ? [p.length] : [])))].sort((a, b) => b - a);
  for (const size of remaining) {
    const pieces = PIECES.flatMap((p, i) => (p.length === size ? [i] : []));
    const moves = placements(s, colour, false, pieces);
    if (!moves.length) continue;
    let best = -Infinity;
    let pick = moves[0]!;
    for (const m of moves) {
      const v = evaluate(s, colour, m, level === 'expert') + rng() * 0.3;
      if (v > best) {
        best = v;
        pick = m;
      }
    }
    return pick;
  }
  return legalMoves(s, seat)[0]!;
}

export interface CoachTip {
  text: string;
  cells: number[];
}

export function coachTip(s: CorneredState): CoachTip {
  const colour = s.turn;
  if (isFirstMove(s, colour))
    return { text: 'Your first piece must cover your glowing corner. Start with a big piece — big pieces are hardest to fit later.', cells: anchors(s, colour) };
  const anc = anchors(s, colour);
  const big = s.remaining[colour]!.some((left, p) => left && PIECES[p]!.length === 5);
  return {
    text: `Glowing squares are where a new piece can touch yours at a corner. ${big ? 'Play your five-square pieces while there is room, and grow toward the middle.' : 'Fit your small pieces into the gaps, and block the squares your opponents need.'}`,
    cells: anc,
  };
}

export const corneredRules: GameRules<CorneredState, CorneredMove, { players: number }> = {
  id: 'cornered',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players) => createState(players),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.seatOf[s.turn]! : null),
  legalMoves,
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

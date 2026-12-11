/**
 * Checkers (brief §6.2): standard American rules on 8×8.
 *
 * Squares are 0–63 (row*8+col); only dark squares ((row+col) odd) are used.
 * Seat 0 starts on rows 5–7 and moves up; seat 1 starts on rows 0–2 and moves
 * down. Seat 0 moves first. Captures are compulsory; a capturing piece must
 * keep jumping while it can; a man that reaches the far row is crowned and
 * its turn ends. Kings move one square diagonally either way.
 *
 * Modern adds flying kings: a king slides any distance along an open
 * diagonal, and jumps a piece any distance away when the squares between are
 * empty, landing on any empty square beyond it (then keeps jumping if it can).
 * Men still move and jump forward only.
 *
 * Modern also adds hidden traps under the fair-play system: one per board quarter
 * (4 total). A trap fires once, when a piece ends its move on it: remove the
 * piece, freeze it for its owner's next turn, or send it back to its home row.
 *
 * You lose when you have no pieces or no legal move. A draw is declared after
 * 80 moves in a row (40 each) with no capture.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { placeBalancedMines } from '../../engine/fairplay';
import { randomInt } from '../../engine/rng';

export type Variant = 'classic' | 'modern';
export type Trap = 'remove' | 'freeze' | 'home';
export const TRAPS: readonly Trap[] = ['remove', 'freeze', 'home'];
export const DRAW_PLIES = 80;

export interface Piece {
  seat: Seat;
  king: boolean;
}

export interface CheckersState {
  variant: Variant;
  board: (Piece | null)[];
  turn: Seat;
  /** Untriggered trap squares (hidden from the UI until the end). */
  traps: number[];
  /** All traps placed at setup (the committed map). */
  trapMap: number[];
  /** Square of a piece frozen for its owner's next turn, per seat. */
  frozen: (number | null)[];
  pliesSinceCapture: number;
  lastMove: CheckersMove | null;
  result: GameStatus;
}

export interface CheckersMove {
  from: number;
  /** Landing squares in order; one entry for a step or single jump. */
  path: number[];
  /** Squares of the pieces jumped, in order. */
  captures: number[];
}

export interface CheckersOptions {
  variant: Variant;
}

export const rowOf = (sq: number) => Math.floor(sq / 8);
export const colOf = (sq: number) => sq % 8;
export const isDark = (sq: number) => (rowOf(sq) + colOf(sq)) % 2 === 1;
const at = (r: number, c: number) => (r >= 0 && r < 8 && c >= 0 && c < 8 ? r * 8 + c : -1);
const forward = (seat: Seat) => (seat === 0 ? -1 : 1);
export const homeRow = (seat: Seat) => (seat === 0 ? 7 : 0);
const kingRow = (seat: Seat) => (seat === 0 ? 0 : 7);

/** One trap per quarter of the board, on dark squares. */
export function trapRegions(): number[][] {
  const regions: number[][] = [[], [], [], []];
  for (let sq = 0; sq < 64; sq++) if (isDark(sq)) regions[(rowOf(sq) < 4 ? 0 : 2) + (colOf(sq) < 4 ? 0 : 1)]!.push(sq);
  return regions;
}

export function createState(variant: Variant, trapMap: number[] = []): CheckersState {
  const board: (Piece | null)[] = Array(64).fill(null);
  for (let sq = 0; sq < 64; sq++) {
    if (!isDark(sq)) continue;
    if (rowOf(sq) <= 2) board[sq] = { seat: 1, king: false };
    if (rowOf(sq) >= 5) board[sq] = { seat: 0, king: false };
  }
  return {
    variant,
    board,
    turn: 0,
    traps: [...trapMap],
    trapMap: [...trapMap],
    frozen: [null, null],
    pliesSinceCapture: 0,
    lastMove: null,
    result: { kind: 'playing' },
  };
}

function dirs(p: Piece): [number, number][] {
  const f = forward(p.seat);
  return p.king ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : [[f, -1], [f, 1]];
}

/** Squares a piece may occupy mid-move: empty, or the square it started on. */
const open = (board: readonly (Piece | null)[], sq: number, from: number) => sq === from || !board[sq];

/** Flying-king jumps from `sq`: [captured square, landing square] pairs. */
function flyingJumps(board: readonly (Piece | null)[], seat: Seat, from: number, sq: number, captures: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    let r = rowOf(sq) + dr;
    let c = colOf(sq) + dc;
    // Glide over empty squares to the first piece on this diagonal.
    while (at(r, c) >= 0 && open(board, at(r, c), from)) {
      r += dr;
      c += dc;
    }
    const victim = at(r, c);
    // A piece already jumped this move stays on the board until the end and blocks the way.
    if (victim < 0 || board[victim]!.seat === seat || captures.includes(victim)) continue;
    r += dr;
    c += dc;
    while (at(r, c) >= 0 && open(board, at(r, c), from)) {
      out.push([victim, at(r, c)]);
      r += dr;
      c += dc;
    }
  }
  return out;
}

/** All jump sequences for the piece on `from` (American rules; flying kings in Modern). */
function jumpsFrom(board: readonly (Piece | null)[], from: number, flying = false): CheckersMove[] {
  const piece = board[from]!;
  const out: CheckersMove[] = [];
  const walk = (sq: number, path: number[], captures: number[], king: boolean) => {
    let extended = false;
    if (king && flying) {
      for (const [mid, land] of flyingJumps(board, piece.seat, from, sq, captures)) {
        extended = true;
        walk(land, [...path, land], [...captures, mid], king);
      }
      if (!extended && path.length > 0) out.push({ from, path, captures });
      return;
    }
    // A man crowned mid-sequence stops (handled by caller); dirs use current status.
    for (const [dr, dc] of dirs({ seat: piece.seat, king })) {
      const mid = at(rowOf(sq) + dr, colOf(sq) + dc);
      const land = at(rowOf(sq) + 2 * dr, colOf(sq) + 2 * dc);
      if (mid < 0 || land < 0) continue;
      const victim = board[mid];
      if (!victim || victim.seat === piece.seat || captures.includes(mid)) continue;
      if (board[land] && land !== from) continue;
      const nextPath = [...path, land];
      const nextCaps = [...captures, mid];
      extended = true;
      if (!king && rowOf(land) === kingRow(piece.seat)) out.push({ from, path: nextPath, captures: nextCaps });
      else walk(land, nextPath, nextCaps, king);
    }
    if (!extended && path.length > 0) out.push({ from, path, captures });
  };
  walk(from, [], [], piece.king);
  return out;
}

function stepsFrom(board: readonly (Piece | null)[], from: number, flying = false): CheckersMove[] {
  const piece = board[from]!;
  const out: CheckersMove[] = [];
  for (const [dr, dc] of dirs(piece)) {
    // A flying king slides as far as the diagonal is open.
    for (let k = 1; k < 8; k++) {
      const to = at(rowOf(from) + dr * k, colOf(from) + dc * k);
      if (to < 0 || board[to]) break;
      out.push({ from, path: [to], captures: [] });
      if (!(flying && piece.king)) break;
    }
  }
  return out;
}

export function legalMoves(s: CheckersState, seat: Seat = s.turn): CheckersMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  const mine: number[] = [];
  for (let sq = 0; sq < 64; sq++) if (s.board[sq]?.seat === seat && s.frozen[seat] !== sq) mine.push(sq);
  const flying = s.variant === 'modern';
  const jumps = mine.flatMap((sq) => jumpsFrom(s.board, sq, flying));
  if (jumps.length) return jumps;
  return mine.flatMap((sq) => stepsFrom(s.board, sq, flying));
}

function pieceCount(board: readonly (Piece | null)[], seat: Seat): number {
  return board.reduce((n, p) => n + (p?.seat === seat ? 1 : 0), 0);
}

export function sameMove(a: CheckersMove, b: CheckersMove): boolean {
  return a.from === b.from && a.path.length === b.path.length && a.path.every((x, i) => x === b.path[i]);
}

function clone(s: CheckersState): CheckersState {
  return { ...s, board: s.board.slice(), traps: s.traps.slice(), frozen: s.frozen.slice() };
}

/** Nearest empty dark square on the seat's home row, then the rows inward. */
function homeSquare(board: readonly (Piece | null)[], seat: Seat, nearCol: number): number | null {
  const home = homeRow(seat);
  for (let k = 0; k < 8; k++) {
    const r = home - forward(seat) * k;
    const options = [];
    for (let c = 0; c < 8; c++) {
      const sq = r * 8 + c;
      if (isDark(sq) && !board[sq]) options.push(sq);
    }
    if (options.length) return options.sort((a, b) => Math.abs(colOf(a) - nearCol) - Math.abs(colOf(b) - nearCol) || a - b)[0]!;
  }
  return null;
}

/** Ends the turn: hands over, checks for a win or draw. */
function finishTurn(s: CheckersState, mover: Seat, events: GameEvent[]): void {
  const next = (mover + 1) % 2;
  s.turn = next;
  if (pieceCount(s.board, mover) === 0) {
    // A trap can take a player's own last piece.
    s.result = { kind: 'won', winners: [next] };
  } else if (pieceCount(s.board, next) === 0) {
    s.result = { kind: 'won', winners: [mover] };
  } else if (s.pliesSinceCapture >= DRAW_PLIES) {
    s.result = { kind: 'draw' };
  } else if (legalMoves(s).length === 0) {
    // Blocked only by a freeze: lose the turn, not the game.
    const frozenSq = s.frozen[next];
    if (frozenSq !== null && frozenSq !== undefined) {
      const unfrozen = { ...s, frozen: s.frozen.map((f, i) => (i === next ? null : f)) };
      if (legalMoves(unfrozen).length > 0) {
        events.push({ kind: 'frozen-pass', seat: next });
        s.frozen[next] = null;
        s.turn = mover;
        if (legalMoves(s).length === 0) s.result = { kind: 'draw' };
        return;
      }
    }
    s.result = { kind: 'won', winners: [mover] };
  }
  if (s.result.kind === 'won') events.push({ kind: 'win', winners: s.result.winners });
}

/** Moves without traps. Used by play (before the trap check) and by the computer's lookahead. */
function moveCore(state: CheckersState, seat: Seat, move: CheckersMove): { s: CheckersState; events: GameEvent[]; crowned: boolean } {
  const s = clone(state);
  const piece = s.board[move.from]!;
  const to = move.path[move.path.length - 1]!;
  s.board[move.from] = null;
  for (const c of move.captures) s.board[c] = null;
  const crowned = !piece.king && rowOf(to) === kingRow(seat);
  s.board[to] = { seat, king: piece.king || crowned };
  for (let o = 0; o < 2; o++) if (s.frozen[o] !== null && move.captures.includes(s.frozen[o]!)) s.frozen[o] = null;
  s.pliesSinceCapture = move.captures.length ? 0 : s.pliesSinceCapture + 1;
  s.lastMove = move;
  const events: GameEvent[] = [{ kind: 'move', seat, from: move.from, to, captures: move.captures.length }];
  if (move.captures.length) events.push({ kind: 'capture', seat, squares: move.captures });
  if (crowned) events.push({ kind: 'crown', seat, square: to });
  return { s, events, crowned };
}

export function applyMove(state: CheckersState, seat: Seat, move: CheckersMove, rng: Rng): Transition<CheckersState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  const legal = legalMoves(state).find((m) => sameMove(m, move));
  if (!legal) throw new Error('illegal move');
  const { s, events } = moveCore(state, seat, legal);
  const to = legal.path[legal.path.length - 1]!;

  const trapIdx = s.traps.indexOf(to);
  if (trapIdx >= 0) {
    s.traps.splice(trapIdx, 1);
    const trap = TRAPS[randomInt(rng, TRAPS.length)]!;
    events.push({ kind: 'trap', seat, square: to, trap });
    if (trap === 'remove') s.board[to] = null;
    else if (trap === 'freeze') s.frozen[seat] = to;
    else {
      const piece = s.board[to]!;
      s.board[to] = null;
      const home = homeSquare(s.board, seat, colOf(to));
      if (home !== null) s.board[home] = piece;
      events.push({ kind: 'sent-home', seat, from: to, to: home });
    }
  }
  // A freeze from an earlier trap has now been served for one turn.
  const served = state.frozen[seat];
  if (served !== null && served !== undefined && s.frozen[seat] === served) s.frozen[seat] = null;
  finishTurn(s, seat, events);
  return { state: s, events };
}

export function onTimeout(state: CheckersState, seat: Seat): Transition<CheckersState> {
  if (seat !== state.turn || state.result.kind !== 'playing') return { state, events: [] };
  const s = clone(state);
  s.frozen[seat] = null; // a lost turn serves a freeze
  s.pliesSinceCapture += 1;
  const events: GameEvent[] = [];
  finishTurn(s, seat, events);
  return { state: s, events };
}

// ---------------------------------------------------------------------------
// Computer opponent: never reads the trap map.

function evaluate(board: readonly (Piece | null)[], seat: Seat): number {
  let score = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (!p) continue;
    const advance = p.king ? 0 : p.seat === 0 ? 7 - rowOf(sq) : rowOf(sq);
    const centre = colOf(sq) >= 2 && colOf(sq) <= 5 && rowOf(sq) >= 2 && rowOf(sq) <= 5 ? 4 : 0;
    const backGuard = !p.king && rowOf(sq) === homeRow(p.seat) ? 6 : 0;
    const v = (p.king ? 175 : 100) + advance * 3 + centre + backGuard;
    score += p.seat === seat ? v : -v;
  }
  return score;
}

function search(s: CheckersState, depth: number, alpha: number, beta: number, me: Seat): number {
  const moves = legalMoves(s);
  if (moves.length === 0) return s.turn === me ? -100_000 - depth : 100_000 + depth;
  if (depth === 0) return evaluate(s.board, me);
  const maximizing = s.turn === me;
  let best = maximizing ? -Infinity : Infinity;
  for (const m of moves) {
    const { s: next } = moveCore(s, s.turn, m);
    next.turn = (s.turn + 1) % 2;
    next.frozen = [null, null];
    const v = search(next, depth - 1, alpha, beta, me);
    if (maximizing) {
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
    } else {
      best = Math.min(best, v);
      beta = Math.min(beta, v);
    }
    if (beta <= alpha) break;
  }
  return best;
}

export function chooseMove(s: CheckersState, seat: Seat, level: AiLevel, rng: Rng): CheckersMove {
  const moves = legalMoves(s, seat);
  if (moves.length === 0) throw new Error('no legal moves');
  if (level === 'simple') {
    // Takes the biggest capture it sees, otherwise moves at random.
    const most = Math.max(...moves.map((m) => m.captures.length));
    const pool = most > 0 ? moves.filter((m) => m.captures.length === most) : moves;
    return pool[randomInt(rng, pool.length)]!;
  }
  // Blind to traps: search the position as if the board had none.
  const blind: CheckersState = { ...s, traps: [], trapMap: [] };
  let best = -Infinity;
  let picks: CheckersMove[] = [];
  for (const m of moves) {
    const { s: next } = moveCore(blind, seat, m);
    next.turn = (seat + 1) % 2;
    next.frozen = [null, null];
    const v = search(next, 4, -Infinity, Infinity, seat);
    if (v > best) {
      best = v;
      picks = [m];
    } else if (v === best) picks.push(m);
  }
  return picks[randomInt(rng, picks.length)]!;
}

export const checkersRules: GameRules<CheckersState, CheckersMove, CheckersOptions> = {
  id: 'checkers',
  minPlayers: 2,
  maxPlayers: 2,
  setup: (_players, options, rng) =>
    createState(options.variant, options.variant === 'modern' ? placeBalancedMines(trapRegions(), 1, rng).cells : []),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves: (s, seat) => legalMoves(s, seat),
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

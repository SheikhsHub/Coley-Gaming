/**
 * Checkers (brief §6.2): standard American rules on 8×8.
 *
 * Squares are 0–63 (row*8+col); only dark squares ((row+col) odd) are used.
 * Seat 0 starts on rows 5–7 and moves up; seat 1 starts on rows 0–2 and moves
 * down. Seat 0 moves first. Captures are compulsory; a capturing piece must
 * keep jumping while it can; a man that reaches the far row is crowned and
 * its turn ends. Kings move one square diagonally either way.
 *
 * Kitchen Table allows quiet moves when a jump is available. The opponent
 * can huff one piece that missed its jump before taking their own turn.
 * First jumps go forward. Later jumps can go backward. Kings can fly.
 *
 * Legacy Modern adds flying kings: a king slides any distance along an open
 * diagonal, and jumps a piece any distance away when the squares between are
 * empty, landing on any empty square beyond it (then keeps jumping if it can).
 * Men still move and jump forward only.
 *
 * Modern also adds planted mines and a shield. Before the first move each
 * player secretly plants two mines on dark squares in their own half (under
 * their own pieces is fine). A mine hurts only the other player: an enemy
 * piece that ends its move on it is blown off the board, and the mine is then
 * shown to everyone. Each player has one shield per game: switch it on with a
 * move and the piece that moves is protected until its owner's next turn — it
 * cannot be jumped, and a mine it lands on is defused instead of firing.
 *
 * You lose when you have no pieces or no legal move. A draw is declared after
 * 80 moves in a row (40 each) with no capture.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { cryptoRng, randomInt } from '../../engine/rng';

export type Variant = 'classic' | 'kitchen' | 'modern';

export function checkersVariant(value: string | undefined): Variant {
  return value === 'kitchen' || value === 'modern' ? value : 'classic';
}
export const DRAW_PLIES = 80;
/** Mines each player plants in Modern. */
export const MINES = 2;

export interface Piece {
  seat: Seat;
  king: boolean;
}

export interface CheckersState {
  variant: Variant;
  board: (Piece | null)[];
  turn: Seat;
  /** Modern starts with secret planting; Classic goes straight to play. */
  phase: 'plant' | 'play';
  /** Live mines, per planter. Each player may see only their own until the end. */
  mines: number[][];
  /** Every mine planted at the start, per planter (shown at the end). */
  planted: number[][];
  /** Squares where a mine went off or was defused (public). */
  blown: number[];
  /** Whether each seat has used its one shield. */
  shieldUsed: boolean[];
  /** Square of each seat's shielded piece; it lasts until that seat's next turn. */
  shielded: (number | null)[];
  pliesSinceCapture: number;
  lastMove: CheckersMove | null;
  /** Pieces the current player may remove before making their own move. */
  huffable?: number[];
  result: GameStatus;
}

export interface CheckersMove {
  from: number;
  /** Landing squares in order; one entry for a step or single jump. */
  path: number[];
  /** Squares of the pieces jumped, in order. */
  captures: number[];
  /** Modern: use this player's one shield on the piece that moves. */
  shield?: boolean;
}

export interface PlantMove {
  kind: 'plant';
  squares: number[];
}

export interface HuffMove {
  kind: 'huff';
  square: number;
}

export type CheckersAction = CheckersMove | PlantMove | HuffMove;
const isPlant = (m: CheckersAction): m is PlantMove => (m as PlantMove | null)?.kind === 'plant';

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

/** Dark squares in a seat's own half: where it may plant mines. */
export function plantSquares(seat: Seat): number[] {
  const out: number[] = [];
  for (let sq = 0; sq < 64; sq++) if (isDark(sq) && (seat === 0 ? rowOf(sq) >= 4 : rowOf(sq) <= 3)) out.push(sq);
  return out;
}

export function randomPlant(seat: Seat, rng: Rng): PlantMove {
  const pool = plantSquares(seat);
  const squares: number[] = [];
  while (squares.length < MINES) {
    const sq = pool.splice(randomInt(rng, pool.length), 1)[0]!;
    squares.push(sq);
  }
  return { kind: 'plant', squares: squares.sort((a, b) => a - b) };
}

/** Seats still to plant. */
export const toPlant = (s: CheckersState): Seat[] => (s.phase === 'plant' ? [0, 1].filter((seat) => s.planted[seat]!.length < MINES) : []);

export function createState(variant: Variant): CheckersState {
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
    phase: variant === 'modern' ? 'plant' : 'play',
    mines: [[], []],
    planted: [[], []],
    blown: [],
    shieldUsed: [false, false],
    shielded: [null, null],
    pliesSinceCapture: 0,
    lastMove: null,
    result: { kind: 'playing' },
  };
}

function dirs(p: Piece, backward = false): [number, number][] {
  const f = forward(p.seat);
  return p.king || backward ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : [[f, -1], [f, 1]];
}

/** Squares a piece may occupy mid-move: empty, or the square it started on. */
const open = (board: readonly (Piece | null)[], sq: number, from: number, cleared: number[]) =>
  sq === from || !board[sq] || cleared.includes(sq);

/** Flying-king jumps from `sq`: [captured square, landing square] pairs. */
function flyingJumps(board: readonly (Piece | null)[], seat: Seat, from: number, sq: number, captures: number[], guard: number | null, cleared: number[], firstForward: boolean): [number, number][] {
  const out: [number, number][] = [];
  for (const [dr, dc] of dirs({ seat, king: !firstForward })) {
    let r = rowOf(sq) + dr;
    let c = colOf(sq) + dc;
    // Glide over empty squares to the first piece on this diagonal.
    while (at(r, c) >= 0 && open(board, at(r, c), from, cleared)) {
      r += dr;
      c += dc;
    }
    const victim = at(r, c);
    // In Modern, a piece already jumped blocks the way until the turn ends.
    if (victim < 0 || board[victim]!.seat === seat || captures.includes(victim) || victim === guard) continue;
    r += dr;
    c += dc;
    while (at(r, c) >= 0 && open(board, at(r, c), from, cleared)) {
      out.push([victim, at(r, c)]);
      r += dr;
      c += dc;
    }
  }
  return out;
}

/** All complete capture paths, with one enemy and an empty landing per jump. */
function jumpsFrom(board: readonly (Piece | null)[], from: number, variant: Variant, guard: number | null): CheckersMove[] {
  const kitchen = variant === 'kitchen';
  const piece = board[from]!;
  const out: CheckersMove[] = [];
  const walk = (sq: number, path: number[], captures: number[], king: boolean) => {
    let extended = false;
    const cleared = kitchen ? captures : [];
    if (king && variant !== 'classic') {
      for (const [mid, land] of flyingJumps(board, piece.seat, from, sq, captures, guard, cleared, kitchen && path.length === 0)) {
        extended = true;
        walk(land, [...path, land], [...captures, mid], king);
      }
      if (!extended && path.length > 0) out.push({ from, path, captures });
      return;
    }
    // A man crowned mid-sequence stops (handled by caller); dirs use current status.
    for (const [dr, dc] of dirs({ seat: piece.seat, king }, kitchen && captures.length > 0)) {
      const mid = at(rowOf(sq) + dr, colOf(sq) + dc);
      const land = at(rowOf(sq) + 2 * dr, colOf(sq) + 2 * dc);
      if (mid < 0 || land < 0) continue;
      const victim = board[mid];
      if (!victim || victim.seat === piece.seat || captures.includes(mid) || mid === guard) continue;
      if (!open(board, land, from, cleared)) continue;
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
  if (s.result.kind !== 'playing' || s.phase !== 'play' || seat !== s.turn) return [];
  const mine: number[] = [];
  for (let sq = 0; sq < 64; sq++) if (s.board[sq]?.seat === seat) mine.push(sq);
  const guard = s.shielded[(seat + 1) % 2] ?? null;
  const jumps = mine.flatMap((sq) => jumpsFrom(s.board, sq, s.variant, guard));
  if (jumps.length && s.variant !== 'kitchen') return jumps;
  return [...jumps, ...mine.flatMap((sq) => stepsFrom(s.board, sq, s.variant !== 'classic'))];
}

export function availableHuffs(s: CheckersState, seat: Seat): HuffMove[] {
  if (s.variant !== 'kitchen' || s.result.kind !== 'playing' || s.turn !== seat) return [];
  return (s.huffable ?? []).filter((square) => s.board[square]?.seat === 1 - seat).map((square) => ({ kind: 'huff', square }));
}

function pieceCount(board: readonly (Piece | null)[], seat: Seat): number {
  return board.reduce((n, p) => n + (p?.seat === seat ? 1 : 0), 0);
}

export function sameMove(a: CheckersMove, b: CheckersMove): boolean {
  return a.from === b.from && a.path.length === b.path.length && a.path.every((x, i) => x === b.path[i]);
}

function clone(s: CheckersState): CheckersState {
  return {
    ...s,
    board: s.board.slice(),
    mines: s.mines.map((m) => m.slice()),
    planted: s.planted.map((m) => m.slice()),
    blown: s.blown.slice(),
    shieldUsed: s.shieldUsed.slice(),
    shielded: s.shielded.slice(),
  };
}

/** Ends the turn: hands over, checks for a win or draw. */
function finishTurn(s: CheckersState, mover: Seat, events: GameEvent[]): void {
  const next = (mover + 1) % 2;
  s.turn = next;
  // The next player's own shield from their last turn has done its job.
  s.shielded[next] = null;
  if (pieceCount(s.board, mover) === 0) {
    // A trap can take a player's own last piece.
    s.result = { kind: 'won', winners: [next] };
  } else if (pieceCount(s.board, next) === 0) {
    s.result = { kind: 'won', winners: [mover] };
  } else if (s.pliesSinceCapture >= DRAW_PLIES) {
    s.result = { kind: 'draw' };
  } else if (legalMoves(s).length === 0 && availableHuffs(s, next).length === 0) {
    s.result = { kind: 'won', winners: [mover] };
  }
  if (s.result.kind === 'won') events.push({ kind: 'win', winners: s.result.winners });
}

/** Moves without mines. Used by play (before the mine check) and by the computer's lookahead. */
function moveCore(state: CheckersState, seat: Seat, move: CheckersMove): { s: CheckersState; events: GameEvent[]; crowned: boolean } {
  const s = clone(state);
  const piece = s.board[move.from]!;
  const to = move.path[move.path.length - 1]!;
  if (state.variant === 'kitchen') {
    const guard = state.shielded[1 - seat] ?? null;
    s.huffable = move.captures.length ? [] : state.board.flatMap((candidate, square) =>
      candidate?.seat === seat && jumpsFrom(state.board, square, state.variant, guard).length
        ? [square === move.from ? to : square] : []);
  }
  s.board[move.from] = null;
  for (const c of move.captures) s.board[c] = null;
  const crowned = !piece.king && rowOf(to) === kingRow(seat);
  s.board[to] = { seat, king: piece.king || crowned };
  s.pliesSinceCapture = move.captures.length ? 0 : s.pliesSinceCapture + 1;
  s.lastMove = move;
  const events: GameEvent[] = [{ kind: 'move', seat, from: move.from, to, captures: move.captures.length }];
  if (move.captures.length) events.push({ kind: 'capture', seat, squares: move.captures });
  if (crowned) events.push({ kind: 'crown', seat, square: to });
  return { s, events, crowned };
}

function plant(state: CheckersState, seat: Seat, move: PlantMove): Transition<CheckersState> {
  if (!toPlant(state).includes(seat)) throw new Error('Your mines are already planted.');
  const allowed = plantSquares(seat);
  const squares = [...new Set(move.squares)];
  if (squares.length !== MINES || !squares.every((sq) => Number.isInteger(sq) && allowed.includes(sq))) {
    throw new Error(`Pick ${MINES} dark squares in your own half.`);
  }
  const s = clone(state);
  s.planted[seat] = squares.sort((a, b) => a - b);
  s.mines[seat] = s.planted[seat]!.slice();
  const events: GameEvent[] = [{ kind: 'planted', seat }];
  if (toPlant(s).length === 0) {
    s.phase = 'play';
    events.push({ kind: 'start' });
  }
  return { state: s, events };
}

function huff(state: CheckersState, seat: Seat, square: number): Transition<CheckersState> {
  if (!availableHuffs(state, seat).some((move) => move.square === square)) throw new Error('That piece cannot be huffed.');
  const s = clone(state);
  s.board[square] = null;
  s.huffable = [];
  s.pliesSinceCapture = 0;
  const events: GameEvent[] = [{ kind: 'huff', seat, square }];
  if (pieceCount(s.board, 1 - seat) === 0) s.result = { kind: 'won', winners: [seat] };
  else if (legalMoves(s).length === 0) s.result = { kind: 'won', winners: [1 - seat] };
  if (s.result.kind === 'won') events.push({ kind: 'win', winners: s.result.winners });
  return { state: s, events };
}

export function applyMove(state: CheckersState, seat: Seat, move: CheckersAction, _rng?: Rng): Transition<CheckersState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (!move || typeof move !== 'object') throw new Error('illegal move');
  if (isPlant(move)) return plant(state, seat, move);
  if (state.phase !== 'play') throw new Error('Plant your mines first.');
  if (seat !== state.turn) throw new Error('not your turn');
  if ('kind' in move) {
    if (move.kind !== 'huff') throw new Error('illegal move');
    return huff(state, seat, move.square);
  }
  const legal = legalMoves(state).find((m) => sameMove(m, move));
  if (!legal) throw new Error('illegal move');
  const { s, events } = moveCore(state, seat, legal);
  const to = legal.path[legal.path.length - 1]!;

  if (move.shield && state.variant === 'modern') {
    if (state.shieldUsed[seat]) throw new Error('Your shield is already used.');
    s.shieldUsed[seat] = true;
    s.shielded[seat] = to;
    events.push({ kind: 'shield', seat, square: to });
  }
  // Only the other player's mines hurt this piece.
  const planter = (seat + 1) % 2;
  const mineIdx = s.mines[planter]!.indexOf(to);
  if (mineIdx >= 0) {
    s.mines[planter]!.splice(mineIdx, 1);
    s.blown.push(to);
    if (s.shielded[seat] === to) events.push({ kind: 'mine-blocked', seat, square: to });
    else {
      s.board[to] = null;
      events.push({ kind: 'mine', seat, square: to });
    }
  }
  finishTurn(s, seat, events);
  return { state: s, events };
}

export function onTimeout(state: CheckersState, seat: Seat): Transition<CheckersState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  // Out of time while planting: the mines go in at random.
  if (state.phase === 'plant') return toPlant(state).includes(seat) ? plant(state, seat, randomPlant(seat, cryptoRng())) : { state, events: [] };
  if (seat !== state.turn) return { state, events: [] };
  const s = clone(state);
  s.pliesSinceCapture += 1;
  if (s.variant === 'kitchen') s.huffable = [];
  const events: GameEvent[] = [];
  finishTurn(s, seat, events);
  return { state: s, events };
}

// ---------------------------------------------------------------------------
// Computer opponent: never reads the other player's mines.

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
  const penalty = chooseHuff(s, s.turn);
  if (penalty) {
    const after = huff(s, s.turn, penalty.square).state;
    if (after.result.kind === 'won') return after.result.winners.includes(me) ? 100_000 + depth : -100_000 - depth;
    return search(after, depth, alpha, beta, me);
  }
  const moves = legalMoves(s);
  if (moves.length === 0) return s.turn === me ? -100_000 - depth : 100_000 + depth;
  if (depth === 0) return evaluate(s.board, me);
  const maximizing = s.turn === me;
  let best = maximizing ? -Infinity : Infinity;
  for (const m of moves) {
    const { s: next } = moveCore(s, s.turn, m);
    next.turn = (s.turn + 1) % 2;
    next.shielded = [null, null];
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

/** Would the piece that `m` moves be jumpable on the reply? */
function exposed(s: CheckersState, seat: Seat, m: CheckersMove): boolean {
  const { s: next } = moveCore(s, seat, m);
  next.turn = (seat + 1) % 2;
  next.shielded = [null, null];
  const to = m.path[m.path.length - 1]!;
  return legalMoves(next).some((r) => r.captures.includes(to));
}

function chooseHuff(s: CheckersState, seat: Seat): HuffMove | undefined {
  const moves = availableHuffs(s, seat);
  return moves.find((move) => s.board[move.square]?.king) ?? moves[0];
}

export function chooseMove(s: CheckersState, seat: Seat, level: AiLevel, rng: Rng): CheckersAction {
  if (s.phase === 'plant') return randomPlant(seat, rng);
  const penalty = chooseHuff(s, seat);
  if (penalty) return penalty;
  const moves = legalMoves(s, seat);
  if (moves.length === 0) throw new Error('no legal moves');
  let pick: CheckersMove;
  if (level === 'simple') {
    // Takes the biggest capture it sees, otherwise moves at random.
    const most = Math.max(...moves.map((m) => m.captures.length));
    const pool = most > 0 ? moves.filter((m) => m.captures.length === most) : moves;
    pick = pool[randomInt(rng, pool.length)]!;
  } else {
    const depth = s.variant === 'kitchen' ? (level === 'expert' ? 3 : 2) : (level === 'expert' ? 5 : 4);
    // Blind to the other player's mines: search the position as if there were none.
    let best = -Infinity;
    let picks: CheckersMove[] = [];
    for (const m of moves) {
      const { s: next } = moveCore(s, seat, m);
      next.turn = (seat + 1) % 2;
      next.shielded = [null, null];
      const v = search(next, depth, -Infinity, Infinity, seat);
      if (v > best) {
        best = v;
        picks = [m];
      } else if (v === best) picks.push(m);
    }
    pick = picks[randomInt(rng, picks.length)]!;
  }
  // Spend the shield to save a king that would otherwise be jumped.
  const useShield = s.variant === 'modern' && !s.shieldUsed[seat] && (pick.captures.length > 0 || s.board[pick.from]!.king) && exposed(s, seat, pick);
  return useShield ? { ...pick, shield: true } : pick;
}

/** The computer's pick as a play move (tests and the tutorial use this). */
export const choosePlay = (s: CheckersState, seat: Seat, level: AiLevel, rng: Rng) => chooseMove(s, seat, level, rng) as CheckersMove;

export const checkersRules: GameRules<CheckersState, CheckersAction, CheckersOptions> = {
  id: 'checkers',
  minPlayers: 2,
  maxPlayers: 2,
  setup: (_players, options) => createState(options.variant),
  currentSeat: (s) => (s.result.kind !== 'playing' ? null : s.phase === 'plant' ? (toPlant(s)[0] ?? null) : s.turn),
  canMove: (s, seat) => s.result.kind === 'playing' && (s.phase === 'plant' ? toPlant(s).includes(seat) : s.turn === seat),
  legalMoves: (s, seat) =>
    s.phase === 'plant'
      ? (toPlant(s).includes(seat) ? [{ kind: 'plant', squares: plantSquares(seat).slice(0, MINES) }] : [])
      : [...availableHuffs(s, seat), ...legalMoves(s, seat)],
  turnKey: (s) => s.variant === 'kitchen' ? String(s.turn) : undefined,
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

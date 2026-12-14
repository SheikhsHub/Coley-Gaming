/**
 * Go (brief §6.4), classic rules: 9×9, 13×13 or 19×19.
 *
 * Black (seat 0) plays first. A stone or group with no empty neighbouring
 * point (liberty) is captured. Suicide is not allowed. Ko: a move may not
 * recreate the position from before the opponent's last move. The game ends
 * when both players pass in a row.
 *
 * Scoring is area scoring with komi (Tromp-Taylor style): every stone on the
 * board counts, plus empty regions that touch only one colour. Stones are not
 * marked dead at the end, so capture dead stones before passing (the coach
 * says so). Komi 7.5 goes to White, so there are no draws.
 *
 * A timeout loses the turn but is not a pass.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt } from '../../engine/rng';

export type BoardSize = 9 | 13 | 19;
export const SIZES: BoardSize[] = [9, 13, 19];
export const KOMI = 7.5;

export type GoMove = { kind: 'place'; point: number } | { kind: 'pass' };

export interface GoState {
  size: BoardSize;
  board: (Seat | null)[];
  turn: Seat;
  /** Board before the previous move, for the ko rule. */
  prevBoard: (Seat | null)[] | null;
  passes: number;
  captured: number[];
  lastMove: GoMove | null;
  moveCount: number;
  result: GameStatus;
  score: Score | null;
}

export interface Score {
  stones: number[];
  territory: number[];
  komi: number;
  total: number[];
  /** Owner of each empty point at the end (null = neutral). */
  owner: (Seat | null)[];
}

export interface GoOptions {
  size: BoardSize;
}

export function createState(size: BoardSize): GoState {
  return {
    size,
    board: Array(size * size).fill(null),
    turn: 0,
    prevBoard: null,
    passes: 0,
    captured: [0, 0],
    lastMove: null,
    moveCount: 0,
    result: { kind: 'playing' },
    score: null,
  };
}

export function neighbours(size: number, p: number): number[] {
  const r = Math.floor(p / size);
  const c = p % size;
  const out: number[] = [];
  if (r > 0) out.push(p - size);
  if (r < size - 1) out.push(p + size);
  if (c > 0) out.push(p - 1);
  if (c < size - 1) out.push(p + 1);
  return out;
}

/** The connected group containing `p` and its liberties. */
export function group(board: readonly (Seat | null)[], size: number, p: number): { stones: number[]; liberties: Set<number> } {
  const colour = board[p];
  const stones: number[] = [];
  const liberties = new Set<number>();
  const seen = new Set<number>([p]);
  const stack = [p];
  while (stack.length) {
    const q = stack.pop()!;
    stones.push(q);
    for (const n of neighbours(size, q)) {
      if (board[n] === null) liberties.add(n);
      else if (board[n] === colour && !seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return { stones, liberties };
}

/** Result of placing a stone, or null if illegal (occupied, suicide, ko). */
export function tryPlace(s: GoState, seat: Seat, p: number): { board: (Seat | null)[]; captured: number[] } | null {
  if (s.board[p] !== null) return null;
  const board = s.board.slice();
  board[p] = seat;
  const captured: number[] = [];
  for (const n of neighbours(s.size, p)) {
    if (board[n] === 1 - seat) {
      const g = group(board, s.size, n);
      if (g.liberties.size === 0) for (const q of g.stones) if (board[q] !== null) {
        board[q] = null;
        captured.push(q);
      }
    }
  }
  if (group(board, s.size, p).liberties.size === 0) return null; // suicide
  if (s.prevBoard && board.every((v, i) => v === s.prevBoard![i])) return null; // ko
  return { board, captured };
}

export function legalPlacements(s: GoState, seat: Seat = s.turn): number[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  const out: number[] = [];
  for (let p = 0; p < s.board.length; p++) if (s.board[p] === null && tryPlace(s, seat, p)) out.push(p);
  return out;
}

export function legalMoves(s: GoState, seat: Seat = s.turn): GoMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  return [...legalPlacements(s, seat).map((point) => ({ kind: 'place' as const, point })), { kind: 'pass' }];
}

export function score(board: readonly (Seat | null)[], size: number, komi = KOMI): Score {
  const stones = [0, 0];
  const territory = [0, 0];
  const owner: (Seat | null)[] = Array(board.length).fill(null);
  for (const v of board) if (v !== null) stones[v]!++;
  const seen = new Set<number>();
  for (let p = 0; p < board.length; p++) {
    if (board[p] !== null || seen.has(p)) continue;
    const region: number[] = [];
    const touches = new Set<Seat>();
    const stack = [p];
    seen.add(p);
    while (stack.length) {
      const q = stack.pop()!;
      region.push(q);
      for (const n of neighbours(size, q)) {
        const v = board[n];
        if (v === null && !seen.has(n)) {
          seen.add(n);
          stack.push(n);
        } else if (v !== null && v !== undefined) touches.add(v);
      }
    }
    if (touches.size === 1) {
      const who = [...touches][0]!;
      territory[who]! += region.length;
      for (const q of region) owner[q] = who;
    }
  }
  return { stones, territory, komi, total: [stones[0]! + territory[0]!, stones[1]! + territory[1]! + komi], owner };
}

function finish(s: GoState): void {
  s.score = score(s.board, s.size);
  const [b, w] = s.score.total as [number, number];
  s.result = { kind: 'won', winners: [b > w ? 0 : 1] };
}

export function applyMove(state: GoState, seat: Seat, move: GoMove): Transition<GoState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  const s: GoState = { ...state, captured: state.captured.slice(), moveCount: state.moveCount + 1, lastMove: move, turn: 1 - seat };
  const events: GameEvent[] = [];
  if (move.kind === 'pass') {
    s.passes = state.passes + 1;
    s.prevBoard = state.board;
    events.push({ kind: 'pass', seat });
    if (s.passes >= 2) {
      finish(s);
      events.push({ kind: 'win', winners: (s.result as { winners: number[] }).winners });
    }
    return { state: s, events };
  }
  const placed = tryPlace(state, seat, move.point);
  if (!placed) throw new Error('illegal move');
  s.prevBoard = state.board;
  s.board = placed.board;
  s.passes = 0;
  s.captured[seat]! += placed.captured.length;
  events.push({ kind: 'place', seat, point: move.point });
  if (placed.captured.length) events.push({ kind: 'capture', seat, points: placed.captured });
  return { state: s, events };
}

export function onTimeout(state: GoState, seat: Seat): Transition<GoState> {
  if (seat !== state.turn || state.result.kind !== 'playing') return { state, events: [] };
  return { state: { ...state, turn: 1 - seat }, events: [] };
}

// ---------------------------------------------------------------------------
// Coaching and computer opponent.

/** Groups of `seat` with exactly one liberty, with that liberty. */
export function ataris(board: readonly (Seat | null)[], size: number, seat: Seat): { stones: number[]; liberty: number }[] {
  const seen = new Set<number>();
  const out: { stones: number[]; liberty: number }[] = [];
  for (let p = 0; p < board.length; p++) {
    if (board[p] !== seat || seen.has(p)) continue;
    const g = group(board, size, p);
    g.stones.forEach((q) => seen.add(q));
    if (g.liberties.size === 1) out.push({ stones: g.stones, liberty: [...g.liberties][0]! });
  }
  return out;
}

/** An empty point all of whose neighbours are `seat`'s stones: filling it is almost always wrong. */
export function isOwnEye(board: readonly (Seat | null)[], size: number, p: number, seat: Seat): boolean {
  return board[p] === null && neighbours(size, p).every((n) => board[n] === seat);
}

function linePreference(size: number, p: number, moveCount: number): number {
  if (moveCount > size * 2) return 0;
  const r = Math.floor(p / size);
  const c = p % size;
  const line = Math.min(r, c, size - 1 - r, size - 1 - c) + 1;
  if (size === 9) return line === 3 ? 6 : line === 4 || line === 5 ? 4 : line === 1 ? -10 : 0;
  return line === 3 || line === 4 ? 6 : line === 1 ? -10 : line === 2 ? -3 : 0;
}

function moveValue(s: GoState, seat: Seat, p: number, expert = false): number {
  const placed = tryPlace(s, seat, p)!;
  const opp = 1 - seat;
  let v = placed.captured.length * 30;
  // Saving our own groups in atari.
  for (const a of ataris(s.board, s.size, seat)) if (a.liberty === p) v += a.stones.length * 25;
  const mine = group(placed.board, s.size, p);
  if (mine.liberties.size === 1) v -= 40 + mine.stones.length * 10; // self-atari
  else v += Math.min(mine.liberties.size, 5) * 2;
  // Threatening opponent groups.
  for (const n of neighbours(s.size, p)) {
    if (placed.board[n] !== opp) continue;
    const g = group(placed.board, s.size, n);
    if (g.liberties.size === 1) v += 8 + g.stones.length * 3;
  }
  if (expert) {
    // Favor connected groups with multiple exits over fragile extensions.
    const contacts = neighbours(s.size, p).filter((n) => s.board[n] === seat).length;
    v += mine.liberties.size === 2 ? -6 : Math.min(mine.liberties.size, 7);
    if (contacts > 1 && mine.liberties.size > 2) v += 4;
  }
  if (isOwnEye(s.board, s.size, p, seat)) v -= 100;
  v += linePreference(s.size, p, s.moveCount);
  // Prefer points next to existing stones a little (shape), but not crowding.
  const near = neighbours(s.size, p).filter((n) => s.board[n] !== null).length;
  v += near === 1 ? 2 : near >= 3 ? -2 : 0;
  return v;
}

export function chooseMove(s: GoState, seat: Seat, level: AiLevel, rng: Rng): GoMove {
  const points = legalPlacements(s, seat).filter((p) => !isOwnEye(s.board, s.size, p, seat));
  if (points.length === 0) return { kind: 'pass' };
  // Very long games: the board is settled in practice, so stop.
  if (s.moveCount > s.size * s.size * 2) return { kind: 'pass' };
  if (level === 'simple') {
    const captures = points.filter((p) => tryPlace(s, seat, p)!.captured.length > 0);
    // Follow a pass late in the game rather than playing on aimlessly.
    if (s.lastMove?.kind === 'pass' && !captures.length && s.moveCount > s.size * s.size / 2) return { kind: 'pass' };
    const pool = captures.length ? captures : points;
    return { kind: 'place', point: pool[randomInt(rng, pool.length)]! };
  }
  // If the opponent passed and we are ahead, end the game.
  if (s.lastMove?.kind === 'pass') {
    const sc = score(s.board, s.size);
    if (sc.total[seat]! > sc.total[1 - seat]!) return { kind: 'pass' };
  }
  let best = -Infinity;
  let picks: number[] = [];
  for (const p of points) {
    const v = moveValue(s, seat, p, level === 'expert') + rng() * 0.5;
    if (v > best) {
      best = v;
      picks = [p];
    } else if (v === best) picks.push(p);
  }
  // Nothing useful left (or only small moves after the opponent passed): pass.
  if (best < -20 || (s.lastMove?.kind === 'pass' && best < 10 && s.moveCount > s.size * 2)) return { kind: 'pass' };
  return { kind: 'place', point: picks[randomInt(rng, picks.length)]! };
}

export interface CoachTip {
  text: string;
  points: number[];
}

export function coachTip(s: GoState, seat: Seat): CoachTip {
  if (s.result.kind !== 'playing') return { text: '', points: [] };
  const opp = 1 - seat;
  const capturable = ataris(s.board, s.size, opp).filter((a) => tryPlace(s, seat, a.liberty));
  if (capturable.length) {
    return { text: 'Their stones on the glowing point’s side have only one liberty left. Play there to capture them!', points: capturable.map((a) => a.liberty) };
  }
  const danger = ataris(s.board, s.size, seat);
  if (danger.length) {
    return {
      text: 'Careful: one of your groups has only one liberty (glowing). Play there to give it more room, or it can be captured.',
      points: danger.map((a) => a.liberty),
    };
  }
  if (s.lastMove?.kind === 'pass') {
    return { text: 'Your opponent passed. If the borders are settled and no stones are left to capture, pass too and the game is scored.', points: [] };
  }
  if (s.moveCount < s.size)
    return { text: 'Early on, claim the corners and sides — they are easiest to surround. The third and fourth lines are good places to start.', points: [] };
  return { text: 'Build walls to surround empty space, and look for enemy stones running short of liberties.', points: [] };
}

export const goRules: GameRules<GoState, GoMove, GoOptions> = {
  id: 'go',
  minPlayers: 2,
  maxPlayers: 2,
  setup: (_players, options) => createState(options.size),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves: (s, seat) => legalMoves(s, seat),
  applyMove: (s, seat, m) => applyMove(s, seat, m),
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

/**
 * Chess for two, head to head on a live clock.
 *
 * Every move is on the clock, like a real match: you move, then you tap your
 * clock to pass the turn. Your clock keeps running until you tap.
 * - Chess Race: both players start with the same time (12, 15 or 20 minutes).
 * - Chess Press: both start with 5 minutes. A move adds 15 seconds, a capture
 *   30, a promotion 45.
 * - A lone king that survives 20 of its own moves forces a draw (stalemate).
 * - Whoever has white moves first and must hold the lighter piece colour.
 *   The first game: the player who started the room. After that: the winner.
 *
 * Pure: chess.js does the board rules (castling, en passant, promotion,
 * check, mate, repetition, fifty moves); this module owns the clocks.
 */
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type { AiLevel, GameEvent, GameRules, GameStatus, MoveContext, Rng, Seat, Transition } from '../../engine/types';
import { chessMinutes, chessMode, type ChessMode } from '../options';
import { chooseChessMove } from './computer';
import { PIECE_COLOURS, isPieceColour, lightness } from './palette';
import { canStillMate } from './timeout';

export const PRESS_MINUTES = 5;
/** Seconds a move, a capture and a promotion add in Chess Press. */
export const PRESS_BONUS = { move: 15_000, capture: 30_000, promotion: 45_000 } as const;
/** Moves a lone king must survive for the game to be drawn. */
export const LONE_KING_MOVES = 20;

/** The two seats. */
export type Pair = 0 | 1;
export type Promotion = 'q' | 'r' | 'b' | 'n';
export type ChessMove =
  | { kind: 'move'; from: string; to: string; promotion?: Promotion }
  | { kind: 'tap' }
  | { kind: 'colour'; id: string };

/** What a rematch carries over from the game before it. */
export interface ChessCarry {
  white: Pair;
  /** Winning seat, or null for a draw. */
  winner: Pair | null;
  colours: [string, string];
}

export interface ChessOptions {
  mode?: ChessMode;
  minutes?: number;
  /** Per seat: true when the computer plays it (it taps its own clock). */
  computers?: boolean[];
  previous?: ChessCarry | null;
}

export interface ChessState {
  mode: ChessMode;
  fen: string;
  /** Seat that plays white and moves first. */
  white: Pair;
  /** Piece colour id by seat. */
  colours: [string, string];
  /** Time left by seat, as of `since` for the seat on the clock. */
  balances: [number, number];
  /** Seat whose clock is running, and who must act next. */
  side: Pair;
  since: number;
  /** 'move': the seat on the clock must move. 'tap': it moved and must tap its clock. */
  phase: 'move' | 'tap';
  /** Half-moves played. */
  moves: number;
  last: [string, string] | null;
  san: string | null;
  /** Seconds the last move added (Chess Press), for display. */
  bonus: number;
  /** How often each position has come up, for repetition. */
  seen: Record<string, number>;
  /** Moves each seat has made since it was left with a lone king. */
  lone: [number, number];
  computers: [boolean, boolean];
  result: GameStatus;
  reason: string;
}

export type { ChessMode };

const other = (seat: Pair): Pair => (seat === 0 ? 1 : 0);
const pair = (seat: Seat): Pair => (seat === 0 ? 0 : 1);
export const sideOf = (state: Pick<ChessState, 'white'>, seat: Pair): 'w' | 'b' => (seat === state.white ? 'w' : 'b');
export const seatOf = (state: Pick<ChessState, 'white'>, colour: 'w' | 'b'): Pair => (colour === 'w' ? state.white : other(state.white));
const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** Whether `seat` may take colour `id` now: not the other's colour, and white stays the lighter. */
export function colourAllowed(state: Pick<ChessState, 'white' | 'colours'>, seat: Pair, id: string): boolean {
  if (!isPieceColour(id)) return false;
  const rival = state.colours[other(seat)];
  if (id === rival) return false;
  return seat === state.white ? lightness(id) > lightness(rival) : lightness(id) < lightness(rival);
}

export function createState(players: number, options: ChessOptions, _rng: Rng, now = 0): ChessState {
  if (players !== 2) throw new Error('Chess needs 2 players');
  const mode = chessMode(options.mode);
  const prev = options.previous ?? null;
  // First game: seat 0 (who started the room). Then the winner; after a draw, the other player.
  const white: Pair = prev ? (prev.winner ?? other(prev.white)) : 0;
  let colours: [string, string] = prev && prev.colours.every(isPieceColour) && prev.colours[0] !== prev.colours[1]
    ? [prev.colours[0], prev.colours[1]]
    : [white === 0 ? 'white' : 'black', white === 0 ? 'black' : 'white'];
  // White must hold the lighter colour: swap if the new first mover has the darker one.
  if (lightness(colours[white]) < lightness(colours[other(white)])) colours = [colours[1], colours[0]];
  const time = (mode === 'press' ? PRESS_MINUTES : chessMinutes(options.minutes)) * 60_000;
  const chess = new Chess();
  return {
    mode, fen: chess.fen(), white, colours,
    balances: [time, time], side: white, since: now, phase: 'move', moves: 0,
    last: null, san: null, bonus: 0, seen: { [positionKey(chess.fen())]: 1 }, lone: [0, 0],
    computers: [options.computers?.[0] === true, options.computers?.[1] === true],
    result: { kind: 'playing' }, reason: '',
  };
}

/** What the next game carries over (the room server keeps this between games). */
export function carryOver(state: ChessState, status?: GameStatus): ChessCarry {
  // The room session's status is the record of the result: a forfeit (pause bank spent)
  // ends the session without the chess state ever learning it.
  const result = status && status.kind !== 'playing' ? status : state.result;
  return { white: state.white, winner: result.kind === 'won' ? result.winners[0] === 1 ? 1 : 0 : null, colours: state.colours };
}

export function isChessState(value: unknown): value is ChessState {
  const s = value as Partial<ChessState> | null;
  return !!s && typeof s.fen === 'string' && typeof s.white === 'number' && Array.isArray(s.colours) && Array.isArray(s.balances);
}

/** Milliseconds `seat` has left as of `now` (it only runs for the seat on the clock). */
export function timeLeftMs(state: ChessState, seat: Pair, now: number): number {
  if (state.result.kind !== 'playing' || seat !== state.side) return Math.max(0, state.balances[seat]);
  return Math.max(0, state.balances[seat] - Math.max(0, now - state.since));
}

function remainingOf(s: ChessState, ctx?: MoveContext): number {
  if (ctx?.remainingMs !== undefined) return Math.max(0, ctx.remainingMs);
  return timeLeftMs(s, s.side, ctx?.now ?? s.since);
}

function setBalance(s: ChessState, seat: Pair, ms: number): [number, number] {
  const b: [number, number] = [s.balances[0], s.balances[1]];
  b[seat] = ms;
  return b;
}

function flagFall(s: ChessState, seat: Pair): Transition<ChessState> {
  const winner = other(seat);
  const chess = new Chess(s.fen);
  const mates = canStillMate(chess, sideOf(s, winner));
  const result: GameStatus = mates ? { kind: 'won', winners: [winner] } : { kind: 'draw' };
  const reason = mates ? 'on time' : 'Time ran out, but there is not enough material to checkmate.';
  return { state: { ...s, balances: setBalance(s, seat, 0), result, reason }, events: [{ kind: 'flag', seat }] };
}

function tapped(s: ChessState, remaining: number, now: number): ChessState {
  return { ...s, balances: setBalance(s, s.side, remaining), side: other(s.side), since: now, phase: 'move', bonus: 0 };
}

function drawReason(chess: Chess, lone: number, seen: number): string {
  if (chess.isStalemate()) return 'Stalemate.';
  if (chess.isInsufficientMaterial()) return 'Draw: not enough material to checkmate.';
  if (seen >= 3) return 'Draw by repetition.';
  if (chess.isDrawByFiftyMoves()) return 'Draw by the fifty-move rule.';
  if (lone >= LONE_KING_MOVES) return `Stalemate: a lone king survived ${LONE_KING_MOVES} moves.`;
  return '';
}

export function applyMove(s: ChessState, who: Seat, move: ChessMove, _rng: Rng, ctx?: MoveContext): Transition<ChessState> {
  if (s.result.kind !== 'playing') throw new Error('game is over');
  const seat = pair(who);
  if (move.kind === 'colour') {
    if (s.moves > 0) throw new Error('Colours are locked once play starts.');
    if (!colourAllowed(s, seat, move.id)) throw new Error('That colour is not available.');
    const colours: [string, string] = [s.colours[0], s.colours[1]];
    colours[seat] = move.id;
    return { state: { ...s, colours }, events: [] };
  }
  if (seat !== s.side) throw new Error('Not your turn.');
  const now = ctx?.now ?? s.since;
  const remaining = remainingOf(s, ctx);
  if (remaining <= 0) return flagFall(s, seat);

  if (move.kind === 'tap') {
    if (s.phase !== 'tap') throw new Error('Move first, then tap your clock.');
    return { state: tapped(s, remaining, now), events: [{ kind: 'tap', seat }] };
  }

  if (s.phase !== 'move') throw new Error('Tap your clock first.');
  const chess = new Chess(s.fen);
  let played;
  try {
    played = chess.move({ from: move.from as Square, to: move.to as Square, promotion: move.promotion as PieceSymbol | undefined });
  } catch {
    throw new Error('Illegal move.');
  }
  const mover = played.color;
  const bonus = s.mode === 'press'
    ? played.promotion ? PRESS_BONUS.promotion : played.captured ? PRESS_BONUS.capture : PRESS_BONUS.move
    : 0;
  const key = positionKey(chess.fen());
  const seen = { ...s.seen, [key]: (s.seen[key] ?? 0) + 1 };
  const alone = chess.board().flat().filter((p) => p && p.color === mover).length === 1;
  const lone: [number, number] = [s.lone[0], s.lone[1]];
  lone[seat] = alone ? lone[seat] + 1 : 0;

  const events: GameEvent[] = [{ kind: 'move', seat, san: played.san }];
  if (played.captured) events.push({ kind: 'capture', seat, piece: played.captured, enPassant: played.isEnPassant() });
  if (played.promotion) events.push({ kind: 'promotion', seat, piece: played.promotion });
  if (played.isKingsideCastle() || played.isQueensideCastle()) events.push({ kind: 'castle', seat });

  let next: ChessState = {
    ...s, fen: chess.fen(), balances: setBalance(s, seat, remaining + bonus), since: now, phase: 'tap',
    moves: s.moves + 1, last: [played.from, played.to], san: played.san, bonus: bonus / 1000, seen, lone,
  };
  if (chess.isCheckmate()) {
    events.push({ kind: 'mate', seat });
    return { state: { ...next, result: { kind: 'won', winners: [seat] }, reason: 'by checkmate' }, events };
  }
  const reason = drawReason(chess, lone[seat], seen[key] ?? 1);
  if (reason) {
    events.push({ kind: 'draw', seat });
    return { state: { ...next, result: { kind: 'draw' }, reason }, events };
  }
  if (chess.isCheck()) events.push({ kind: 'check', seat });
  // A computer taps its own clock.
  if (s.computers[seat]) {
    next = tapped(next, remaining + bonus, now);
    events.push({ kind: 'tap', seat });
  }
  return { state: next, events };
}

function onTimeout(s: ChessState): Transition<ChessState> {
  if (s.result.kind !== 'playing') return { state: s, events: [] };
  return flagFall(s, s.side);
}

function legalMoves(s: ChessState, seat: Seat): ChessMove[] {
  if (s.result.kind !== 'playing' || seat !== s.side) return [];
  if (s.phase === 'tap') return [{ kind: 'tap' }];
  return new Chess(s.fen).moves({ verbose: true }).map((m) => ({ kind: 'move', from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion as Promotion } : {}) }));
}

function chooseMove(s: ChessState, _seat: Seat, level: AiLevel, rng: Rng): ChessMove {
  if (s.phase === 'tap') return { kind: 'tap' };
  const best = chooseChessMove(new Chess(s.fen), level, rng);
  if (!best) throw new Error('No legal moves.');
  return { kind: 'move', from: best.from, to: best.to, ...(best.promotion ? { promotion: best.promotion as Promotion } : {}) };
}

export const chessRules: GameRules<ChessState, ChessMove, ChessOptions> = {
  id: 'chess',
  minPlayers: 2,
  maxPlayers: 2,
  setup: createState,
  currentSeat: (s) => (s.result.kind === 'playing' ? s.side : null),
  // Either player may pick their colour before the first move.
  canMove: (s, seat) => s.result.kind === 'playing' && (seat === s.side || (s.moves === 0 && (seat === 0 || seat === 1))),
  legalMoves,
  applyMove,
  onTimeout,
  status: (s) => s.result,
  nextDeadline: (s) => (s.result.kind === 'playing' ? s.since + s.balances[s.side] : null),
  shiftClock: (s, ms) => ({ ...s, since: s.since + ms }),
  computerDelayMs: () => 650,
  chooseMove,
};

export { PIECE_COLOURS };

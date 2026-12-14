/**
 * Dominoes, double-six set (28 tiles), 2–4 players, each for themselves —
 * or, with four players, optional partners: seats 1 & 3 against 2 & 4.
 * A partner's hand win counts for the team.
 *
 * Each hand deals 7 tiles to everyone. With four players every tile is dealt
 * and it is the Jamaican block game: can't play, you pass. With two or three,
 * the leftover tiles are a boneyard: can't play, you draw until you can (or
 * the boneyard is empty, then you pass).
 *
 * The first hand is led by whoever holds the double six (with fewer players,
 * the highest double, else the highest tile), which must be played first.
 * Later hands are led by the last hand's winner, with any tile.
 *
 * Play a tile that matches an open end. First to play every tile wins the
 * hand. If nobody can play, the hand is blocked: the lowest pip total wins
 * (a tie wins nobody that hand; with partners, a tie between teammates
 * still wins it for the team). First to win the target number of hands
 * wins the game ("six love" = six hands).
 *
 * Slams: each player may slam a tile down twice a game. It plays exactly like
 * any other tile; every screen shakes (and phones that can, vibrate).
 *
 * Hands and the boneyard are hidden information (see the registry).
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { cryptoRng, randomInt, shuffle } from '../../engine/rng';

/** A tile as "a-b" with a ≤ b. */
export type Tile = string;
export type End = 'L' | 'R';

export interface DominoOptions {
  /** Hands to win the game. */
  target?: number;
  /** Four players only: seats across from each other are partners. */
  partners?: boolean;
}

import { DOMINO_TARGETS as TARGETS } from '../options';
export { TARGETS };
/** Slams each player gets per game. */
export const SLAMS = 2;

export interface Placed {
  /** Pips as shown left to right. */
  a: number;
  b: number;
  tile: Tile;
}

export interface DominoState {
  players: number;
  target: number;
  /** Partners mode: seat i's partner is seat (i + 2) % 4. */
  partners: boolean;
  hands: Tile[][];
  boneyard: Tile[];
  line: Placed[];
  turn: Seat;
  /** The tile the first hand must open with, until it is played. */
  mustOpen: Tile | null;
  wins: number[];
  /** Slams each seat has left this game. */
  slams: number[];
  handNo: number;
  /** Passes in a row (a full round of passes blocks the hand). */
  passes: number;
  /** Tiles played on the left end this hand, so the screen can keep the opening tile in place. Absent in older saved games. */
  leftPlays?: number;
  lastHand: { winner: Seat | null; blocked: boolean; pips: number[]; handNo: number } | null;
  result: GameStatus;
}

export type DominoMove = { tile: Tile; end: End; slam?: boolean };

export const pips = (t: Tile): [number, number] => t.split('-').map(Number) as [number, number];
const total = (h: readonly Tile[]) => h.reduce((n, t) => n + pips(t)[0] + pips(t)[1], 0);
const isDouble = (t: Tile) => pips(t)[0] === pips(t)[1];

export function makeSet(): Tile[] {
  const out: Tile[] = [];
  for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) out.push(`${a}-${b}`);
  return out;
}

export function ends(s: Pick<DominoState, 'line'>): [number, number] | null {
  return s.line.length ? [s.line[0]!.a, s.line[s.line.length - 1]!.b] : null;
}

function fits(s: Pick<DominoState, 'line'>, tile: Tile): End[] {
  const e = ends(s);
  if (!e) return ['R'];
  const [x, y] = pips(tile);
  const out: End[] = [];
  if (x === e[0] || y === e[0]) out.push('L');
  if (x === e[1] || y === e[1]) out.push('R');
  // Same number at both ends still offers both: the player chooses where the chain grows.
  return out;
}

const playable = (s: DominoState, seat: Seat) => s.hands[seat]!.some((t) => fits(s, t).length > 0);

function sortTiles(h: Tile[]): Tile[] {
  return [...h].sort((p, q) => pips(p)[0] - pips(q)[0] || pips(p)[1] - pips(q)[1]);
}

function deal(players: number, rng: Rng) {
  const set = shuffle(makeSet(), rng);
  return { hands: Array.from({ length: players }, (_, i) => sortTiles(set.slice(i * 7, i * 7 + 7))), boneyard: set.slice(players * 7) };
}

/** Who opens the first hand, and with which tile. */
function opener(hands: Tile[][]): { seat: Seat; tile: Tile } {
  let best: { seat: Seat; tile: Tile; v: number } | null = null;
  hands.forEach((h, seat) =>
    h.forEach((tile) => {
      const [a, b] = pips(tile);
      const v = (a === b ? 100 : 0) + a + b;
      if (!best || v > best.v) best = { seat, tile, v };
    }),
  );
  return best!;
}

/**
 * Settles the start of `seat`'s turn: draws from the boneyard until they can
 * play, or passes. Ends the hand when it is blocked.
 */
function settle(s: DominoState, seat: Seat, events: GameEvent[], rng: Rng): DominoState {
  let state = s;
  for (let guard = 0; guard < 200; guard++) {
    if (state.mustOpen || playable(state, seat)) return { ...state, turn: seat };
    if (state.boneyard.length > 0) {
      const hands = state.hands.map((h) => [...h]);
      hands[seat] = sortTiles([...hands[seat]!, state.boneyard[0]!]);
      state = { ...state, hands, boneyard: state.boneyard.slice(1) };
      events.push({ kind: 'draw', seat });
      continue;
    }
    events.push({ kind: 'pass', seat });
    const passes = state.passes + 1;
    if (passes >= state.players) return endHand({ ...state, passes }, null, events, rng);
    state = { ...state, passes };
    seat = (seat + 1) % state.players;
  }
  return endHand(state, null, events, rng);
}

/** The seats on `seat`'s side: just them, or them and their partner. */
export function teamOf(s: Pick<DominoState, 'partners'>, seat: Seat): Seat[] {
  return s.partners ? [seat % 2, (seat % 2) + 2] : [seat];
}

function endHand(s: DominoState, domino: Seat | null, events: GameEvent[], rng: Rng): DominoState {
  const counts = s.hands.map(total);
  let winner: Seat | null = domino;
  if (winner === null) {
    const low = Math.min(...counts);
    const lows = counts.flatMap((c, i) => (c === low ? [i] : []));
    // A tie only wins if every tied player is on the same side.
    const side = teamOf(s, lows[0]!);
    winner = lows.every((i) => side.includes(i)) ? lows[0]! : null;
  }
  const team = winner === null ? [] : teamOf(s, winner);
  const wins = s.wins.map((w, i) => (team.includes(i) ? w + 1 : w));
  const lastHand = { winner, blocked: domino === null, pips: counts, handNo: s.handNo };
  events.push({ kind: 'hand', seat: winner ?? undefined, blocked: domino === null });
  if (winner !== null && wins[winner]! >= s.target) {
    events.push({ kind: 'win', winners: team });
    return { ...s, wins, lastHand, result: { kind: 'won', winners: team } };
  }
  // Next hand: the winner leads (on a tied block, the same leader as before leads again).
  const { hands, boneyard } = deal(s.players, rng);
  const lead = winner ?? s.turn;
  const fresh: DominoState = { ...s, hands, boneyard, line: [], wins, handNo: s.handNo + 1, passes: 0, leftPlays: 0, mustOpen: null, lastHand, turn: lead };
  return settle(fresh, lead, events, rng);
}

export function createState(players: number, options: DominoOptions, rng: Rng): DominoState {
  if (players < 2 || players > 4) throw new Error('Dominoes needs 2–4 players');
  const target = TARGETS.includes(options.target as (typeof TARGETS)[number]) ? options.target! : 6;
  const partners = players === 4 && options.partners === true;
  const { hands, boneyard } = deal(players, rng);
  const open = opener(hands);
  return { players, target, partners, hands, boneyard, line: [], turn: open.seat, mustOpen: open.tile, wins: Array(players).fill(0), slams: Array(players).fill(SLAMS), handNo: 1, passes: 0, leftPlays: 0, lastHand: null, result: { kind: 'playing' } };
}

export function legalMoves(s: DominoState, seat: Seat): DominoMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  if (s.mustOpen) return s.hands[seat]!.includes(s.mustOpen) ? [{ tile: s.mustOpen, end: 'R' }] : [];
  return s.hands[seat]!.flatMap((tile) => fits(s, tile).map((end) => ({ tile, end })));
}

export function applyMove(state: DominoState, seat: Seat, move: DominoMove, rng: Rng): Transition<DominoState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  if (!legalMoves(state, seat).some((m) => m.tile === move?.tile && m.end === move.end)) throw new Error('That tile does not fit there.');
  const slam = move.slam === true;
  if (slam && !((state.slams?.[seat] ?? 0) > 0)) throw new Error('No slams left.');
  const [x, y] = pips(move.tile);
  const e = ends(state);
  let placed: Placed;
  if (!e) placed = { a: x, b: y, tile: move.tile };
  else if (move.end === 'L') placed = y === e[0] ? { a: x, b: y, tile: move.tile } : { a: y, b: x, tile: move.tile };
  else placed = x === e[1] ? { a: x, b: y, tile: move.tile } : { a: y, b: x, tile: move.tile };
  const line = move.end === 'L' ? [placed, ...state.line] : [...state.line, placed];
  const hands = state.hands.map((h, i) => (i === seat ? h.filter((t) => t !== move.tile) : h));
  const events: GameEvent[] = [{ kind: 'play', seat, tile: move.tile, end: move.end, ...(slam ? { slam: true } : {}) }];
  const slams = slam ? (state.slams ?? []).map((n, i) => (i === seat ? n - 1 : n)) : state.slams;
  const leftPlays = (state.leftPlays ?? 0) + (e && move.end === 'L' ? 1 : 0);
  const s: DominoState = { ...state, hands, line, slams, mustOpen: null, passes: 0, leftPlays };
  const after = hands[seat]!.length === 0 ? endHand(s, seat, events, rng) : settle(s, (seat + 1) % state.players, events, rng);
  return { state: after, events };
}

/** Time ran out: the player passes. */
export function onTimeout(state: DominoState, seat: Seat): Transition<DominoState> {
  if (seat !== state.turn || state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [{ kind: 'timeout', seat }, { kind: 'pass', seat }];
  // A timed-out opener plays the forced tile instead, so a hand can always start.
  // onTimeout gets no random source; a fresh deal must still be unpredictable.
  if (state.mustOpen) return applyMove(state, seat, { tile: state.mustOpen, end: 'R' }, cryptoRng());
  const passes = state.passes + 1;
  const s = { ...state, passes };
  const fixed = cryptoRng();
  const next = passes >= state.players ? endHand(s, null, events, fixed) : settle(s, (seat + 1) % state.players, events, fixed);
  return { state: next, events };
}

// ---------------------------------------------------------------------------
// Computer player. Simple plays any tile. Challenging dumps heavy tiles and
// doubles first and keeps the numbers it holds most of open. (It reads only
// its own hand, so it plays partners the same way.)

export function chooseMove(s: DominoState, seat: Seat, level: AiLevel, rng: Rng): DominoMove {
  const moves = legalMoves(s, seat);
  if (moves.length === 0) throw new Error('no legal moves');
  if (level === 'simple') return moves[randomInt(rng, moves.length)]!;
  const hand = s.hands[seat]!;
  const holds = (n: number, except: Tile) => hand.filter((t) => t !== except && pips(t).includes(n)).length;
  const score = (m: DominoMove) => {
    const [x, y] = pips(m.tile);
    const e = ends(s);
    let open = y;
    if (e) open = m.end === 'L' ? (y === e[0] ? x : y) : x === e[1] ? y : x;
    const otherEnd = e ? e[m.end === 'L' ? 1 : 0] : x;
    const future = level === 'expert' ? 2 * holds(open, m.tile) + 3 * holds(otherEnd, m.tile) : 0;
    return x + y + (isDouble(m.tile) ? 4 : 0) + holds(open, m.tile) * 3 + future;
  };
  const best = Math.max(...moves.map(score));
  const top = moves.filter((m) => score(m) === best);
  const pick = top[randomInt(rng, top.length)]!;
  // Slam the winning tile: dominoing out.
  return hand.length === 1 && (s.slams?.[seat] ?? 0) > 0 ? { ...pick, slam: true } : pick;
}

export const dominoRules: GameRules<DominoState, DominoMove, DominoOptions> = {
  id: 'dominoes',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves,
  applyMove,
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

export function redactDominoes(s: DominoState, seat: Seat | null, hidden: Tile): DominoState {
  return { ...s, hands: s.hands.map((h, i) => (i === seat ? h : h.map(() => hidden))), boneyard: s.boneyard.map(() => hidden) };
}

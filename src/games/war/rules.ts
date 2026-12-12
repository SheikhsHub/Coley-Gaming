/**
 * War, 2–4 players, one 52-card deck dealt out evenly (with three players one
 * card is left out). Aces are high.
 *
 * Every player still holding cards flips their top card in seat order. The
 * highest card takes all the flipped cards to the bottom of its owner's pile.
 * A tie for highest is a war: the tied players each lay up to three cards
 * face down and flip one more; the highest of those takes the whole pot (ties
 * go to war again). A tied player with no cards left drops out of that war.
 *
 * Timed game (15, 30 or 60 minutes): when time is up, the battle in progress
 * finishes (wars included), then most cards wins (a tie shares the win).
 * Unlimited: play until one player has every card (stops at a long safety
 * limit, then most cards wins).
 *
 * The clock is read only to decide whether time is up between battles. In a
 * room that is the server's clock; on one screen, this device's.
 *
 * The order of each pile, and face-down war cards, are hidden information.
 */
import type { GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { cryptoRng, shuffle } from '../../engine/rng';

export type Card = string;
/** Minutes for a timed game, or 'full' for unlimited. */
export type WarLength = '15' | '30' | '60' | 'full';
export const WAR_LENGTHS: readonly WarLength[] = ['15', '30', '60', 'full'];

export interface WarOptions {
  length?: WarLength;
}

/** Unknown or old values ('quick') become a 15-minute game. */
export function warLength(raw: unknown): WarLength {
  return WAR_LENGTHS.includes(raw as WarLength) ? (raw as WarLength) : '15';
}

let clock = () => Date.now();
/** Tests only: replace the clock. */
export function setWarClock(f: () => number) {
  clock = f;
}

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const rankOf = (c: Card) => c.slice(0, -1);
export const power = (c: Card) => RANKS.indexOf(rankOf(c));

/** Safety stop for an unlimited game that never ends on its own. */
export const FULL_LIMIT = 5000;

export interface Battle {
  /** Face-up cards flipped in the deciding round. */
  flips: { seat: Seat; card: Card }[];
  winner: Seat;
  /** Cards the winner took. */
  size: number;
  /** How many wars it took (0 = a plain battle). */
  wars: number;
}

export interface WarState {
  length: WarLength;
  /** When a timed game stops starting new battles (epoch ms), or null for unlimited. */
  endsAt: number | null;
  /** Face-down piles; index 0 is the top. */
  piles: Card[][];
  /** Every card in the middle, face down or up. */
  pot: Card[];
  /** This round's face-up card per seat. */
  up: (Card | null)[];
  /** Seats still in the current battle. */
  contenders: Seat[];
  wars: number;
  turn: Seat;
  battles: number;
  last: Battle | null;
  result: GameStatus;
}

export type WarMove = { kind: 'flip' };

export function makeDeck(): Card[] {
  const out: Card[] = [];
  for (const s of ['S', 'H', 'D', 'C']) for (const r of RANKS) out.push(r + s);
  return out;
}

export const cardsOf = (s: WarState, seat: Seat) => s.piles[seat]!.length;

function finish(piles: Card[][]): GameStatus {
  const best = Math.max(...piles.map((p) => p.length));
  return { kind: 'won', winners: piles.flatMap((p, i) => (p.length === best ? [i] : [])) };
}

/** Starts the next battle, or ends the game. */
function nextBattle(s: Omit<WarState, 'contenders' | 'turn' | 'up' | 'wars'>, players: number): WarState {
  const holding = s.piles.flatMap((p, i) => (p.length > 0 ? [i] : []));
  const timeUp = s.endsAt !== null && clock() >= s.endsAt;
  const over = holding.length <= 1 || timeUp || s.battles >= FULL_LIMIT;
  return {
    ...s,
    up: Array(players).fill(null),
    contenders: over ? [] : holding,
    wars: 0,
    turn: holding[0] ?? 0,
    result: over ? finish(s.piles) : { kind: 'playing' },
  };
}

export function createState(players: number, options: WarOptions, rng: Rng): WarState {
  if (players < 2 || players > 4) throw new Error('War needs 2–4 players');
  const deck = shuffle(makeDeck(), rng);
  const each = Math.floor(52 / players);
  const piles = Array.from({ length: players }, (_, i) => deck.slice(i * each, (i + 1) * each));
  const length = warLength(options.length);
  const endsAt = length === 'full' ? null : clock() + Number(length) * 60_000;
  return nextBattle({ length, endsAt, piles, pot: [], battles: 0, last: null, result: { kind: 'playing' } }, players);
}

export function legalMoves(s: WarState, seat: Seat): WarMove[] {
  return s.result.kind === 'playing' && seat === s.turn ? [{ kind: 'flip' }] : [];
}

export function applyMove(state: WarState, seat: Seat, _move: WarMove, rng: Rng): Transition<WarState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  const piles = state.piles.map((p) => [...p]);
  const pot = [...state.pot];
  const up = [...state.up];
  const events: GameEvent[] = [];
  const pile = piles[seat]!;
  // In a war, lay up to three face down first, keeping one to flip.
  if (state.wars > 0) pot.push(...pile.splice(0, Math.min(3, pile.length - 1)));
  const card = pile.shift()!;
  pot.push(card);
  up[seat] = card;
  events.push({ kind: 'flip', seat, card });

  const left = state.contenders.filter((c) => up[c] === null);
  if (left.length > 0) return { state: { ...state, piles, pot, up, turn: left[0]! }, events };

  // Everyone in this round has flipped: settle it.
  const flips = state.contenders.map((c) => ({ seat: c, card: up[c]! }));
  const top = Math.max(...flips.map((f) => power(f.card)));
  const tied = flips.filter((f) => power(f.card) === top).map((f) => f.seat);
  if (tied.length > 1) {
    const able = tied.filter((t) => piles[t]!.length > 0);
    if (able.length > 1) {
      events.push({ kind: 'war', seats: able });
      const cleared = up.map((u, i) => (able.includes(i) ? null : u));
      return { state: { ...state, piles, pot, up: cleared, contenders: able, wars: state.wars + 1, turn: able[0]! }, events };
    }
    // Only one tied player can go on (or none): they take it.
    tied.splice(0, tied.length, able[0] ?? tied[0]!);
  }
  const winner = tied[0]!;
  piles[winner] = [...piles[winner]!, ...shuffle(pot, rng)];
  const last: Battle = { flips, winner, size: pot.length, wars: state.wars };
  events.push({ kind: 'battle', seat: winner, size: pot.length, wars: state.wars });
  const next = nextBattle({ length: state.length, endsAt: state.endsAt, piles, pot: [], battles: state.battles + 1, last, result: { kind: 'playing' } }, piles.length);
  if (next.result.kind === 'won') events.push({ kind: 'win', winners: next.result.winners });
  return { state: next, events };
}

export const warRules: GameRules<WarState, WarMove, WarOptions> = {
  id: 'war',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, options, rng) => createState(players, options ?? {}, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves,
  applyMove,
  // Skipping a flip is impossible in War, so time running out flips for you.
  // A won pot is shuffled with a strong random source, so no one can predict their pile.
  onTimeout: (s, seat) => (seat === s.turn && s.result.kind === 'playing' ? applyMove(s, seat, { kind: 'flip' }, cryptoRng()) : { state: s, events: [] }),
  status: (s) => s.result,
  chooseMove: () => ({ kind: 'flip' }),
};

/** What a seat may see: pile sizes and face-up cards, never pile order or face-down cards. */
export function redactWar(s: WarState, hidden: Card): WarState {
  return { ...s, piles: s.piles.map((p) => p.map(() => hidden)), pot: s.pot.map(() => hidden) };
}

/** The screen lands a tie's face-down cards one at a time, this far apart. */
export const WAR_DEAL_MS = 450;

/**
 * How long a room waits after a tie: three face-down cards per tied player
 * land, then a short beat. The computer and the turn clock wait this long.
 */
export function warDealPause(tied: number): number {
  return 600 + tied * 3 * WAR_DEAL_MS;
}

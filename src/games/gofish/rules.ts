/**
 * Go Fish, 2–4 players, one standard 52-card deck.
 *
 * Deal 7 cards each with two players, 5 each with three or four; the rest is
 * the pond. On your turn, ask one player for a rank you already hold. If they
 * have any, they hand over all of them and you ask again. If not: "Go fish" —
 * draw one card. Draw the rank you asked for and you ask again; otherwise the
 * turn passes left. Four of a rank make a book, laid down at once. A player
 * with no cards draws one from the pond at the start of their turn; with the
 * pond empty too, they sit out. When all 13 books are down, most books wins
 * (a tie shares the win).
 *
 * Hands and the pond are hidden information: the room server sends each seat
 * only its own hand (see the registry). Events never name a drawn card.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt, shuffle } from '../../engine/rng';

export type Card = string;

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const;
export const RANK_NAME: Record<string, string> = { J: 'Jacks', Q: 'Queens', K: 'Kings', A: 'Aces' };
export const rankName = (r: string) => RANK_NAME[r] ?? `${r}s`;
export const rankOf = (c: Card) => c.slice(0, -1);

export interface Ask {
  seat: Seat;
  target: Seat;
  rank: string;
  /** Cards handed over; 0 means "Go fish". */
  got: number;
  /** Fished the very rank asked for (shown to everyone, as at a real table). */
  lucky: boolean;
}

export interface GoFishState {
  hands: Card[][];
  pond: Card[];
  /** Ranks of the books each seat has laid down. */
  books: string[][];
  turn: Seat;
  /** The latest asks, newest last (public). */
  log: Ask[];
  result: GameStatus;
}

export interface GoFishMove {
  target: Seat;
  rank: string;
}

const LOG_KEEP = 24;

export function makeDeck(): Card[] {
  const out: Card[] = [];
  for (const s of ['S', 'H', 'D', 'C']) for (const r of RANKS) out.push(r + s);
  return out;
}

export function sortHand(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => RANKS.indexOf(rankOf(a) as (typeof RANKS)[number]) - RANKS.indexOf(rankOf(b) as (typeof RANKS)[number]) || a.localeCompare(b));
}

/** Lays down every complete rank in `seat`'s hand. Mutates the copies given. */
function takeBooks(hands: Card[][], books: string[][], seat: Seat, events: GameEvent[]) {
  const counts = new Map<string, number>();
  for (const c of hands[seat]!) counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1);
  for (const [rank, n] of counts)
    if (n === 4) {
      hands[seat] = hands[seat]!.filter((c) => rankOf(c) !== rank);
      books[seat] = [...books[seat]!, rank];
      events.push({ kind: 'book', seat, rank });
    }
}

const totalBooks = (books: string[][]) => books.reduce((n, b) => n + b.length, 0);

function finish(books: string[][]): GameStatus {
  const best = Math.max(...books.map((b) => b.length));
  return { kind: 'won', winners: books.flatMap((b, i) => (b.length === best ? [i] : [])) };
}

/**
 * Hands the turn to `seat` (or the next player who can play) and settles the
 * start of that turn: an empty hand draws from the pond; with nobody left to
 * ask, the player draws instead and the turn moves on.
 */
function startTurn(hands: Card[][], pond: Card[], books: string[][], seat: Seat, events: GameEvent[]): { turn: Seat; result: GameStatus } {
  const n = hands.length;
  for (let guard = 0; guard < n * 60; guard++) {
    if (totalBooks(books) === 13) return { turn: seat, result: finish(books) };
    if (hands[seat]!.length === 0) {
      if (pond.length === 0) {
        seat = (seat + 1) % n;
        continue;
      }
      hands[seat] = [...hands[seat]!, pond.shift()!];
      events.push({ kind: 'draw', seat });
      takeBooks(hands, books, seat, events);
      if (hands[seat]!.length === 0) continue;
    }
    if (hands.some((h, i) => i !== seat && h.length > 0)) return { turn: seat, result: { kind: 'playing' } };
    // Everyone else is out of cards: fish one and pass.
    if (pond.length > 0) {
      hands[seat] = [...hands[seat]!, pond.shift()!];
      events.push({ kind: 'draw', seat });
      takeBooks(hands, books, seat, events);
    }
    seat = (seat + 1) % n;
  }
  // Unreachable with a real deck; a safe stop rather than a hang.
  return { turn: seat, result: finish(books) };
}

export function createState(players: number, rng: Rng): GoFishState {
  if (players < 2 || players > 4) throw new Error('Go Fish needs 2–4 players');
  const deck = shuffle(makeDeck(), rng);
  const each = players === 2 ? 7 : 5;
  const hands = Array.from({ length: players }, (_, i) => deck.slice(i * each, (i + 1) * each));
  const pond = deck.slice(players * each);
  const books: string[][] = hands.map(() => []);
  const events: GameEvent[] = [];
  hands.forEach((_, i) => takeBooks(hands, books, i, events));
  const { turn, result } = startTurn(hands, pond, books, 0, events);
  return { hands: hands.map(sortHand), pond, books, turn, log: [], result };
}

export function legalMoves(s: GoFishState, seat: Seat = s.turn): GoFishMove[] {
  if (s.result.kind !== 'playing' || seat !== s.turn) return [];
  const ranks = [...new Set(s.hands[seat]!.map(rankOf))];
  const targets = s.hands.flatMap((h, i) => (i !== seat && h.length > 0 ? [i] : []));
  return targets.flatMap((target) => ranks.map((rank) => ({ target, rank })));
}

export function applyMove(state: GoFishState, seat: Seat, move: GoFishMove): Transition<GoFishState> {
  if (state.result.kind !== 'playing') throw new Error('game over');
  if (seat !== state.turn) throw new Error('not your turn');
  const { target, rank } = move ?? ({} as GoFishMove);
  if (!legalMoves(state, seat).some((m) => m.target === target && m.rank === rank)) throw new Error('You can only ask someone with cards for a rank you hold.');
  const hands = state.hands.map((h) => [...h]);
  const pond = [...state.pond];
  const books = state.books.map((b) => [...b]);
  const events: GameEvent[] = [];
  const given = hands[target]!.filter((c) => rankOf(c) === rank);
  let again = false;
  let lucky = false;
  if (given.length > 0) {
    hands[target] = hands[target]!.filter((c) => rankOf(c) !== rank);
    hands[seat] = [...hands[seat]!, ...given];
    events.push({ kind: 'give', seat, target, rank, count: given.length });
    again = true;
  } else {
    events.push({ kind: 'fish', seat, target, rank });
    if (pond.length > 0) {
      const card = pond.shift()!;
      hands[seat] = [...hands[seat]!, card];
      lucky = rankOf(card) === rank;
      events.push(lucky ? { kind: 'lucky', seat, rank } : { kind: 'draw', seat });
      again = lucky;
    }
  }
  takeBooks(hands, books, seat, events);
  const log = [...state.log, { seat, target, rank, got: given.length, lucky }].slice(-LOG_KEEP);
  const next = again ? seat : (seat + 1) % hands.length;
  const { turn, result } = startTurn(hands, pond, books, next, events);
  if (result.kind === 'won') events.push({ kind: 'win', winners: result.winners });
  return { state: { hands: hands.map(sortHand), pond, books, turn, log, result }, events };
}

/** Time ran out: the player loses the turn. */
export function onTimeout(state: GoFishState, seat: Seat): Transition<GoFishState> {
  if (seat !== state.turn || state.result.kind !== 'playing') return { state, events: [] };
  const hands = state.hands.map((h) => [...h]);
  const pond = [...state.pond];
  const books = state.books.map((b) => [...b]);
  const events: GameEvent[] = [{ kind: 'timeout', seat }];
  const { turn, result } = startTurn(hands, pond, books, (seat + 1) % hands.length, events);
  return { state: { ...state, hands: hands.map(sortHand), pond, books, turn, result }, events };
}

// ---------------------------------------------------------------------------
// Computer player. Simple asks at random. Challenging remembers the table:
// a player who asked for a rank holds it until they hand it over or book it.

/** Ranks each seat is known to hold, from the public ask log. */
export function knownRanks(s: GoFishState): Set<string>[] {
  const known = s.hands.map(() => new Set<string>());
  for (const a of s.log) {
    known[a.seat]!.add(a.rank);
    known[a.target]!.delete(a.rank);
  }
  s.books.forEach((b) => b.forEach((r) => known.forEach((k) => k.delete(r))));
  return known;
}

export function chooseMove(s: GoFishState, seat: Seat, level: AiLevel, rng: Rng): GoFishMove {
  const moves = legalMoves(s, seat);
  if (moves.length === 0) throw new Error('no legal moves');
  if (level === 'simple') return moves[randomInt(rng, moves.length)]!;
  const known = knownRanks(s);
  const sure = moves.filter((m) => known[m.target]!.has(m.rank));
  if (sure.length && level !== 'expert') return sure[randomInt(rng, sure.length)]!;
  const pool = sure.length ? sure : moves;
  // Otherwise ask for the rank we hold most of, from whoever holds the most cards.
  const count = (r: string) => s.hands[seat]!.filter((c) => rankOf(c) === r).length;
  const score = (m: GoFishMove) => {
    const lastAsk = [...s.log].reverse().find((entry) => entry.target === m.target && entry.rank === m.rank);
    const stale = level === 'expert' && !sure.length && lastAsk && s.log.indexOf(lastAsk) >= s.log.length - s.hands.length;
    return count(m.rank) * 10 + s.hands[m.target]!.length - (stale ? 25 : 0);
  };
  const best = Math.max(...pool.map(score));
  const top = pool.filter((m) => score(m) === best);
  return top[randomInt(rng, top.length)]!;
}

export const goFishRules: GameRules<GoFishState, GoFishMove, Record<string, never>> = {
  id: 'gofish',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (players, _o, rng) => createState(players, rng),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves: (s, seat) => legalMoves(s, seat),
  applyMove: (s, seat, move) => applyMove(s, seat, move),
  onTimeout,
  status: (s) => s.result,
  chooseMove,
};

/** What `seat` may see: its own hand; everyone else's cards and the pond as backs. */
export function redactGoFish(s: GoFishState, seat: Seat | null, hidden: Card): GoFishState {
  return { ...s, hands: s.hands.map((h, i) => (i === seat ? h : h.map(() => hidden))), pond: s.pond.map(() => hidden) };
}

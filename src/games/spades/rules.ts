/**
 * Spades, classic cookout rules (brief §6.7).
 *
 * Four players; seats 0 & 2 are Team 1, seats 1 & 3 are Team 2. Play goes
 * clockwise 0 → 1 → 2 → 3. Two 2s are removed and two Jokers added, so each
 * player still gets 13 cards. Trump order: Big Joker, Little Joker, 2♠,
 * A♠ … 3♠. Jokers and the 2♠ count as spades.
 *
 * Bids: 1–13, Nil (0) or Blind Nil (0, chosen before looking). Each team must
 * bid at least four books ("the board"): if a partner bid Nil the other must
 * bid at least 4, and two partners' numbers must add up to at least 4.
 * Spades cannot be led until broken (someone cut with one), unless the leader
 * holds only spades. Following suit is enforced, so reneging cannot happen in
 * the app; `renegePenalty` documents the table rule (three books).
 *
 * Scoring per hand: make the team bid → 10 × bid + 1 per overtrick (bag);
 * miss it → −10 × bid. Nil ±100, Blind Nil ±200; books won by a nil bidder
 * count as bags, not toward the partner's bid. Every 10 bags: −100 (setting).
 * First team to the target (500) wins; a team at −200 or below loses.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { randomInt, seededRng, shuffle } from '../../engine/rng';

export type Suit = 'S' | 'H' | 'D' | 'C';
/** 'BJ', 'LJ', or rank + suit: '2S', '10H', 'AD'. */
export type Card = string;

export interface SpadesSettings {
  /** Which two 2s leave the deck. */
  removed: 'CH' | 'CD' | 'HD';
  /** Points lost per 10 bags; 0 turns the penalty off. */
  bagPenalty: number;
  target: number;
}
export const DEFAULT_SETTINGS: SpadesSettings = { removed: 'CH', bagPenalty: 100, target: 500 };
export const LOSE_AT = -200;

export interface Bid {
  n: number;
  nil: boolean;
  blind: boolean;
}

export interface HandResult {
  handNo: number;
  bids: Bid[];
  books: number[];
  teamBid: number[];
  teamBooks: number[];
  points: number[];
  bagsAdded: number[];
  lines: string[][];
  scores: number[];
  bags: number[];
}

export interface SpadesState {
  settings: SpadesSettings;
  seed: number;
  handNo: number;
  dealer: Seat;
  hands: Card[][];
  phase: 'bidding' | 'playing';
  bids: (Bid | null)[];
  turn: Seat;
  leader: Seat;
  trick: { seat: Seat; card: Card }[];
  books: number[];
  spadesBroken: boolean;
  /** Every card played this hand, in order (public information). */
  played: Card[];
  lastTrick: { cards: { seat: Seat; card: Card }[]; winner: Seat } | null;
  scores: number[];
  bags: number[];
  history: HandResult[];
  result: GameStatus;
}

export type SpadesMove = { kind: 'bid'; n: number; blind?: boolean } | { kind: 'play'; card: Card };

export const SUIT_NAME: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

export const teamOf = (seat: Seat): number => seat % 2;
export const partnerOf = (seat: Seat): Seat => (seat + 2) % 4;

export function suitOf(card: Card): Suit {
  if (card === 'BJ' || card === 'LJ') return 'S';
  return card.slice(-1) as Suit;
}
export function rankOf(card: Card): string {
  return card === 'BJ' ? 'Big Joker' : card === 'LJ' ? 'Little Joker' : card.slice(0, -1);
}
export const isTrump = (card: Card) => suitOf(card) === 'S';

/** Strength within its suit; trumps rank Big Joker > Little Joker > 2♠ > A♠ … 3♠. */
export function power(card: Card): number {
  if (card === 'BJ') return 100;
  if (card === 'LJ') return 99;
  if (card === '2S') return 98;
  return RANKS.indexOf(rankOf(card)) + 2;
}

export function cardName(card: Card): string {
  if (card === 'BJ' || card === 'LJ') return rankOf(card);
  return `${rankOf(card)}${SUIT_SYMBOL[suitOf(card)]}`;
}

export function makeDeck(removed: SpadesSettings['removed']): Card[] {
  const out: Card[] = ['BJ', 'LJ'];
  const gone = new Set(removed.split('').map((s) => `2${s}`));
  for (const s of ['S', 'H', 'D', 'C'] as Suit[]) for (const r of RANKS) if (!gone.has(r + s)) out.push(r + s);
  return out;
}

/** Display order: spades (high first) then hearts, clubs, diamonds. */
export function sortHand(cards: Card[]): Card[] {
  const order: Suit[] = ['S', 'H', 'C', 'D'];
  return cards.slice().sort((a, b) => order.indexOf(suitOf(a)) - order.indexOf(suitOf(b)) || power(b) - power(a));
}

function deal(seed: number, handNo: number, settings: SpadesSettings): Card[][] {
  const deck = shuffle(makeDeck(settings.removed), seededRng(seed + handNo * 7919));
  return [0, 1, 2, 3].map((p) => sortHand(deck.slice(p * 13, p * 13 + 13)));
}

function newHand(s: Omit<SpadesState, 'hands' | 'phase' | 'bids' | 'turn' | 'leader' | 'trick' | 'books' | 'spadesBroken' | 'played' | 'lastTrick'>, dealer: Seat): SpadesState {
  return {
    ...s,
    dealer,
    hands: deal(s.seed, s.handNo, s.settings),
    phase: 'bidding',
    bids: [null, null, null, null],
    turn: (dealer + 1) % 4,
    leader: (dealer + 1) % 4,
    trick: [],
    books: [0, 0, 0, 0],
    spadesBroken: false,
    played: [],
    lastTrick: null,
  };
}

export function createState(settings: Partial<SpadesSettings> = {}, seed = 1, dealer: Seat = 3): SpadesState {
  return newHand(
    {
      settings: { ...DEFAULT_SETTINGS, ...settings },
      seed,
      handNo: 1,
      dealer,
      scores: [0, 0],
      bags: [0, 0],
      history: [],
      result: { kind: 'playing' },
    },
    dealer,
  );
}

// ---------- Bidding ----------

/** Bids this seat may make now. Index 0 = Nil. */
export function allowedBids(s: SpadesState, seat: Seat): { nil: boolean; blindNil: boolean; numbers: number[] } {
  const partner = s.bids[partnerOf(seat)];
  let min = 1;
  let nil = true;
  if (partner) {
    if (partner.nil) {
      min = 4;
      nil = false;
    } else {
      min = Math.max(1, 4 - partner.n);
      nil = partner.n >= 4;
    }
  }
  const max = 13 - (partner && !partner.nil ? partner.n : 0);
  const numbers: number[] = [];
  for (let n = min; n <= max; n++) numbers.push(n);
  return { nil, blindNil: nil, numbers };
}

// ---------- Play ----------

export function legalCards(s: SpadesState, seat: Seat): Card[] {
  if (s.phase !== 'playing' || s.turn !== seat) return [];
  const hand = s.hands[seat]!;
  if (s.trick.length === 0) {
    if (s.spadesBroken) return hand.slice();
    const nonSpades = hand.filter((c) => !isTrump(c));
    return nonSpades.length ? nonSpades : hand.slice();
  }
  const led = suitOf(s.trick[0]!.card);
  const follow = hand.filter((c) => suitOf(c) === led);
  return follow.length ? follow : hand.slice();
}

export function trickWinner(trick: { seat: Seat; card: Card }[]): { seat: Seat; card: Card } {
  const led = suitOf(trick[0]!.card);
  let best = trick[0]!;
  for (const t of trick.slice(1)) {
    const bt = isTrump(best.card);
    const tt = isTrump(t.card);
    if ((tt && !bt) || (suitOf(t.card) === suitOf(best.card) && power(t.card) > power(best.card))) best = t;
    else if (!tt && !bt && suitOf(t.card) === led && suitOf(best.card) !== led) best = t;
  }
  return best;
}

// ---------- Scoring ----------

export function scoreHand(
  bids: Bid[],
  books: number[],
  bagsBefore: number[],
  scoresBefore: number[],
  settings: SpadesSettings,
  handNo = 0,
): HandResult {
  const teams = [0, 1].map((t) => {
    let bid = 0;
    let took = 0;
    let points = 0;
    let bags = 0;
    const lines: string[] = [];
    for (const p of [t, t + 2]) {
      const b = bids[p]!;
      const got = books[p]!;
      if (b.nil) {
        const v = b.blind ? 200 : 100;
        const name = b.blind ? 'Blind nil' : 'Nil';
        if (got === 0) {
          points += v;
          lines.push(`${name} made (no books): +${v}`);
        } else {
          points -= v;
          bags += got;
          lines.push(`${name} broken (took ${got}): −${v}; those ${got} count as bags`);
        }
      } else {
        bid += b.n;
        took += got;
      }
    }
    if (bid > 0) {
      if (took >= bid) {
        const over = took - bid;
        points += bid * 10 + over;
        bags += over;
        lines.push(`Bid ${bid}, took ${took}: ${bid} × 10 = +${bid * 10}${over ? `, plus ${over} bag${over > 1 ? 's' : ''} = +${over}` : ''}`);
      } else {
        points -= bid * 10;
        lines.push(`Bid ${bid}, took only ${took} — set: −${bid * 10}`);
      }
    }
    let bagTotal = bagsBefore[t]! + bags;
    if (settings.bagPenalty > 0) {
      while (bagTotal >= 10) {
        bagTotal -= 10;
        points -= settings.bagPenalty;
        lines.push(`Bags reached 10: −${settings.bagPenalty} (bags reset)`);
      }
    }
    return { bid, took, points, bags, bagTotal, lines, score: scoresBefore[t]! + points };
  });
  return {
    handNo,
    bids,
    books,
    teamBid: teams.map((x) => x.bid),
    teamBooks: teams.map((x) => x.took),
    points: teams.map((x) => x.points),
    bagsAdded: teams.map((x) => x.bags),
    lines: teams.map((x) => x.lines),
    scores: teams.map((x) => x.score),
    bags: teams.map((x) => x.bagTotal),
  };
}

/** Table rule (not reachable in the app, which enforces following suit): a renege moves three books to the other team. */
export function renegePenalty(teamBooks: number[], offender: number): number[] {
  const moved = Math.min(3, teamBooks[offender]!);
  return teamBooks.map((v, t) => (t === offender ? v - moved : v + moved));
}

export function gameResult(scores: number[], target: number): GameStatus {
  const [a, b] = scores as [number, number];
  const aLost = a <= LOSE_AT;
  const bLost = b <= LOSE_AT;
  if (aLost && !bLost) return { kind: 'won', winners: [1, 3] };
  if (bLost && !aLost) return { kind: 'won', winners: [0, 2] };
  if (a >= target || b >= target || (aLost && bLost)) {
    if (a > b) return { kind: 'won', winners: [0, 2] };
    if (b > a) return { kind: 'won', winners: [1, 3] };
  }
  return { kind: 'playing' };
}

// ---------- Moves ----------

export function applyMove(s: SpadesState, seat: Seat, m: SpadesMove): Transition<SpadesState> {
  if (s.result.kind !== 'playing' || s.turn !== seat) throw new Error('Not your turn');
  const events: GameEvent[] = [];
  if (m.kind === 'bid') {
    if (s.phase !== 'bidding') throw new Error('Bidding is over');
    const ok = allowedBids(s, seat);
    const nil = m.n === 0;
    if (nil ? !(m.blind ? ok.blindNil : ok.nil) : !ok.numbers.includes(m.n)) throw new Error('Bid not allowed');
    const bids = s.bids.slice();
    bids[seat] = { n: m.n, nil, blind: nil && !!m.blind };
    events.push({ kind: 'bid', seat, n: m.n, nil, blind: !!m.blind });
    const done = bids.every(Boolean);
    return { state: { ...s, bids, phase: done ? 'playing' : 'bidding', turn: done ? s.leader : (seat + 1) % 4 }, events };
  }
  if (s.phase !== 'playing') throw new Error('Still bidding');
  if (!legalCards(s, seat).includes(m.card)) throw new Error('Card not allowed');
  const hands = s.hands.map((h, i) => (i === seat ? h.filter((c) => c !== m.card) : h));
  const trick = [...s.trick, { seat, card: m.card }];
  const broke = !s.spadesBroken && isTrump(m.card);
  events.push({ kind: 'play', seat, card: m.card, cut: broke && trick.length > 1 });
  if (broke) events.push({ kind: 'broken', seat });
  let next: SpadesState = { ...s, hands, trick, played: [...s.played, m.card], spadesBroken: s.spadesBroken || broke };
  if (trick.length < 4) return { state: { ...next, turn: (seat + 1) % 4 }, events };

  const win = trickWinner(trick);
  const books = next.books.map((v, p) => (p === win.seat ? v + 1 : v));
  events.push({ kind: 'trick', seat: win.seat, card: win.card });
  next = { ...next, books, trick: [], lastTrick: { cards: trick, winner: win.seat }, turn: win.seat, leader: win.seat };
  if (hands[0]!.length > 0) return { state: next, events };

  // Hand over: score it, then deal the next hand or end the game.
  const r = scoreHand(next.bids as Bid[], books, next.bags, next.scores, next.settings, next.handNo);
  const result = gameResult(r.scores, next.settings.target);
  events.push({ kind: 'hand', points: r.points });
  if (result.kind === 'won') events.push({ kind: 'win', seats: result.winners });
  const base = { ...next, scores: r.scores, bags: r.bags, history: [...next.history, r], result };
  if (result.kind !== 'playing') return { state: base, events };
  const dealer = (next.dealer + 1) % 4;
  const dealt = newHand({ ...base, handNo: next.handNo + 1 }, dealer);
  return { state: { ...dealt, lastTrick: next.lastTrick }, events };
}

/** Lowest card first: side suits before trumps, low before high. */
export function lowestFirst(cards: Card[]): Card[] {
  return cards.slice().sort((a, b) => Number(isTrump(a)) - Number(isTrump(b)) || power(a) - power(b));
}

/** Owner decision 2026-12-10: on timeout the lowest legal card (or lowest allowed bid) is played. */
export function onTimeout(s: SpadesState): Transition<SpadesState> {
  if (s.result.kind !== 'playing') return { state: s, events: [] };
  if (s.phase === 'bidding') {
    // Partner bid 13: no number fits under the 13-book cap, so the only bid left is nil.
    const ok = allowedBids(s, s.turn);
    return applyMove(s, s.turn, { kind: 'bid', n: ok.numbers[0] ?? 0 });
  }
  return applyMove(s, s.turn, { kind: 'play', card: lowestFirst(legalCards(s, s.turn))[0]! });
}

// ---------- Computer ----------

export interface BidAdvice {
  estimate: number;
  lines: string[];
}

/** Counts likely books in a hand, with the reason for each. */
export function countBooks(hand: Card[]): BidAdvice {
  const lines: string[] = [];
  let est = 0;
  const spades = hand.filter(isTrump);
  const top = ['BJ', 'LJ', '2S', 'AS'].filter((c) => spades.includes(c));
  for (const c of top) {
    est += 1;
    lines.push(`${cardName(c)} — a top trump, almost always a book (+1)`);
  }
  if (spades.includes('KS')) {
    const v = spades.length >= 3 ? 1 : 0.5;
    est += v;
    lines.push(`K♠ with ${spades.length - 1} other spade${spades.length === 2 ? '' : 's'} to protect it (+${v})`);
  }
  if (spades.includes('QS') && spades.length >= 4) {
    est += 0.5;
    lines.push('Q♠ with long spades (+½)');
  }
  if (spades.length > 4) {
    est += spades.length - 4;
    lines.push(`${spades.length} spades — the extra ${spades.length - 4} beyond four usually win late (+${spades.length - 4})`);
  }
  for (const s of ['H', 'C', 'D'] as Suit[]) {
    const cards = hand.filter((c) => suitOf(c) === s);
    if (cards.length === 0 && spades.length >= 3) {
      est += 1;
      lines.push(`No ${SUIT_NAME[s].toLowerCase()} — you can cut them with a spade (+1)`);
    } else if (cards.length === 1 && spades.length >= 3 && !cards.includes(`A${s}`)) {
      est += 0.5;
      lines.push(`Only one ${SUIT_NAME[s].toLowerCase().slice(0, -1)} — you can cut soon (+½)`);
    }
    if (cards.includes(`A${s}`) && cards.length <= 6) {
      est += 1;
      lines.push(`A${SUIT_SYMBOL[s]} — the highest ${SUIT_NAME[s].toLowerCase().slice(0, -1)} (+1)`);
    }
    if (cards.includes(`K${s}`) && cards.length >= 2 && cards.length <= 5) {
      est += 0.7;
      lines.push(`K${SUIT_SYMBOL[s]} with another ${SUIT_NAME[s].toLowerCase().slice(0, -1)} — wins once the ace is gone (+¾)`);
    }
  }
  if (!lines.length) lines.push('No sure books — a weak hand. Consider Nil if you also have only low spades.');
  return { estimate: est, lines };
}

function nilSafe(hand: Card[]): boolean {
  const spades = hand.filter(isTrump);
  if (spades.some((c) => power(c) >= 11)) return false; // J♠ or higher
  if (spades.length > 3) return false;
  for (const s of ['H', 'C', 'D'] as Suit[]) {
    const cards = hand.filter((c) => suitOf(c) === s);
    if (cards.some((c) => power(c) >= 13) && cards.length < 4) return false; // unguarded K/A
  }
  return countBooks(hand).estimate < 1.5;
}

export function chooseBid(s: SpadesState, seat: Seat, level: AiLevel, rng: Rng): SpadesMove {
  const ok = allowedBids(s, seat);
  const hand = s.hands[seat]!;
  if (!ok.numbers.length) return { kind: 'bid', n: 0 };
  if (level !== 'simple' && ok.nil && nilSafe(hand)) return { kind: 'bid', n: 0 };
  let n = Math.round(countBooks(hand).estimate);
  if (level === 'simple') n += randomInt(rng, 3) - 1;
  n = Math.min(Math.max(n, ok.numbers[0]!), ok.numbers[ok.numbers.length - 1]!);
  return { kind: 'bid', n };
}

/** Cards nobody has played that this seat cannot see. */
function unseen(s: SpadesState, seat: Seat): Set<Card> {
  const known = new Set([...s.played, ...s.hands[seat]!, ...s.trick.map((t) => t.card)]);
  return new Set(makeDeck(s.settings.removed).filter((c) => !known.has(c)));
}

/** True if no unseen card of the same suit beats it. */
function isBoss(s: SpadesState, seat: Seat, card: Card): boolean {
  for (const c of unseen(s, seat)) if (suitOf(c) === suitOf(card) && power(c) > power(card)) return false;
  return true;
}

function beats(card: Card, current: Card, led: Suit): boolean {
  return trickWinner([{ seat: 0, card: current }, { seat: 1, card }]).seat === 1 && (isTrump(card) || suitOf(card) === led || isTrump(current));
}

export interface Plan {
  card: Card;
  why: string;
}

/** The Challenging computer's choice, with a plain-English reason (used by the "Suggest a card" button). */
export function planCard(s: SpadesState, seat: Seat, expert = false): Plan {
  const legal = legalCards(s, seat);
  const low = lowestFirst(legal);
  const me = s.bids[seat]!;
  const partner = partnerOf(seat);
  const pBid = s.bids[partner]!;
  const need = (me.nil ? 0 : me.n) + (pBid.nil ? 0 : pBid.n) - (me.nil ? 0 : s.books[seat]!) - (pBid.nil ? 0 : s.books[partner]!);
  const highestLoser = (winner: Card, led: Suit) => {
    const losers = legal.filter((c) => !beats(c, winner, led));
    return losers.length ? losers.sort((a, b) => power(b) - power(a))[0]! : null;
  };

  if (s.trick.length === 0) {
    if (me.nil) return { card: low[0]!, why: 'You bid Nil, so lead your lowest card — let someone else win it.' };
    const bosses = legal.filter((c) => !isTrump(c) && isBoss(s, seat, c));
    const trumpsLeft = expert ? [...unseen(s, seat)].filter(isTrump).length : 0;
    if (expert && need > 1 && trumpsLeft > 0) {
      const boss = legal.find((c) => isTrump(c) && isBoss(s, seat, c));
      if (boss) return { card: boss, why: 'Draw outstanding trumps before cashing your strongest side suits.' };
    }
    if (need > 0 && bosses.length) {
      const c = bosses.sort((a, b) => power(b) - power(a))[0]!;
      return { card: c, why: `${cardName(c)} is the highest ${SUIT_NAME[suitOf(c)].toLowerCase()} left, so leading it should win a book your team needs.` };
    }
    const trumpBoss = legal.filter((c) => isTrump(c) && isBoss(s, seat, c));
    if (need > 0 && trumpBoss.length && s.spadesBroken) {
      const c = trumpBoss[0]!;
      return { card: c, why: `${cardName(c)} is the highest trump left — lead it to pull out other players’ spades.` };
    }
    // Lead low from the longest side suit.
    const side = low.filter((c) => !isTrump(c));
    if (side.length) {
      const counts = (c: Card) => s.hands[seat]!.filter((x) => suitOf(x) === suitOf(c)).length;
      const c = side.slice().sort((a, b) => counts(b) - counts(a) || power(a) - power(b))[0]!;
      return { card: c, why: `Lead a low card from your longest suit (${SUIT_NAME[suitOf(c)].toLowerCase()}); keep your high cards for later.` };
    }
    return { card: low[0]!, why: 'Only spades left — lead your lowest one.' };
  }

  const led = suitOf(s.trick[0]!.card);
  const best = trickWinner(s.trick);
  const partnerWinning = best.seat === partner;
  const last = s.trick.length === 3;
  const winners = legal.filter((c) => beats(c, best.card, led)).sort((a, b) => Number(isTrump(a)) - Number(isTrump(b)) || power(a) - power(b));
  const following = legal.some((c) => suitOf(c) === led);

  if (me.nil) {
    const c = highestLoser(best.card, led);
    if (c) return { card: c, why: `You bid Nil: play your highest card that still loses (${cardName(c)}) to get rid of danger cards safely.` };
    return { card: low[0]!, why: 'You bid Nil but every card wins here — play the lowest and hope someone beats it.' };
  }
  if (pBid.nil && (partnerWinning || !s.trick.some((t) => t.seat === partner))) {
    if (winners.length) {
      const c = winners[winners.length - 1]!;
      return { card: c, why: `Your partner bid Nil — win this book with ${cardName(c)} so they don’t have to.` };
    }
  }
  if (partnerWinning && (last || isBoss(s, seat, best.card))) {
    return { card: low[0]!, why: `Your partner is already winning this book with ${cardName(best.card)}, so play your lowest card (${cardName(low[0]!)}).` };
  }
  if (need > 0 && winners.length) {
    const c = last ? winners[0]! : winners.find((w) => isBoss(s, seat, w) || isTrump(w)) ?? winners[0]!;
    if (!following && isTrump(c)) return { card: c, why: `You have no ${SUIT_NAME[led].toLowerCase()}, so you may cut with a spade. ${cardName(c)} wins the book your team needs.` };
    return { card: c, why: `Your team still needs ${need} book${need > 1 ? 's' : ''}. ${cardName(c)} is the cheapest card that wins this one.` };
  }
  if (need <= 0) {
    const c = highestLoser(best.card, led);
    if (c) return { card: c, why: `Your team has made its bid. Extra books become bags, so play a card that loses (${cardName(c)}).` };
  }
  return {
    card: low[0]!,
    why: following ? `You can’t win this one — follow suit with your lowest ${SUIT_NAME[led].toLowerCase().slice(0, -1)}.` : `You can’t win this one — throw away your lowest card (${cardName(low[0]!)}).`,
  };
}

export function chooseMove(s: SpadesState, seat: Seat, level: AiLevel, rng: Rng): SpadesMove {
  if (s.phase === 'bidding') return chooseBid(s, seat, level, rng);
  if (level !== 'simple') return { kind: 'play', card: planCard(s, seat, level === 'expert').card };
  const legal = legalCards(s, seat);
  // Simple: usually the lowest legal card, sometimes any.
  if (rng() < 0.5) return { kind: 'play', card: lowestFirst(legal)[0]! };
  return { kind: 'play', card: legal[randomInt(rng, legal.length)]! };
}

/** Plain-English account of a finished trick, for the guided hand. */
export function explainTrick(t: { cards: { seat: Seat; card: Card }[]; winner: Seat }, names: string[]): string {
  const lead = t.cards[0]!;
  const led = suitOf(lead.card);
  const win = t.cards.find((c) => c.seat === t.winner)!;
  const parts = [`${names[lead.seat]} led ${cardName(lead.card)} (${SUIT_NAME[led].toLowerCase()}).`];
  const cutters = t.cards.filter((c) => isTrump(c.card) && led !== 'S');
  if (cutters.length) {
    parts.push(`${cutters.map((c) => `${names[c.seat]} had no ${SUIT_NAME[led].toLowerCase()} and cut with ${cardName(c.card)}`).join('; ')}.`);
    parts.push(`Any spade beats any ${SUIT_NAME[led].toLowerCase().slice(0, -1)}, and the highest spade wins, so ${names[win.seat]} takes the book with ${cardName(win.card)}.`);
  } else {
    const offs = t.cards.filter((c) => suitOf(c.card) !== led);
    if (offs.length) parts.push(`${offs.map((c) => names[c.seat]).join(' and ')} had no ${SUIT_NAME[led].toLowerCase()} and threw off ${offs.map((c) => cardName(c.card)).join(', ')} — that can’t win.`);
    parts.push(`The highest ${led === 'S' ? 'spade' : SUIT_NAME[led].toLowerCase().slice(0, -1)} wins: ${names[win.seat]} takes the book with ${cardName(win.card)}.`);
  }
  if (teamOf(win.seat) === 0) parts.push('That book counts for your team.');
  return parts.join(' ');
}

/** The rule that applies right now, for the coach panel. */
export function ruleNow(s: SpadesState, seat: Seat): string {
  if (s.phase === 'bidding') {
    const ok = allowedBids(s, seat);
    const p = s.bids[partnerOf(seat)];
    if (p?.nil) return 'Your partner bid Nil, so you must bid at least 4 — the team has to cover the board.';
    if (p) return `Your partner bid ${p.n}. Together you must bid at least 4 (the board), so your lowest bid is ${ok.numbers[0]}.`;
    return 'Count the books your hand should win. Your team must bid at least 4 between you.';
  }
  if (s.trick.length === 0) {
    if (!s.spadesBroken && s.hands[seat]!.some((c) => !isTrump(c)))
      return 'You lead. Spades are not broken yet, so you can’t lead a spade (Jokers and the 2♠ count as spades).';
    return 'You lead. Any card is allowed.';
  }
  const led = suitOf(s.trick[0]!.card);
  if (s.hands[seat]!.some((c) => suitOf(c) === led))
    return `${SUIT_NAME[led]} were led — you must follow suit with a ${SUIT_NAME[led].toLowerCase().slice(0, -1)}.`;
  return `You have no ${SUIT_NAME[led].toLowerCase()}, so you can play anything — cut with a spade to win it, or throw away a low card.`;
}

export const spadesRules: GameRules<SpadesState, SpadesMove, { settings?: Partial<SpadesSettings>; seed?: number; dealer?: Seat }> = {
  id: 'spades',
  minPlayers: 4,
  maxPlayers: 4,
  setup: (_players, options, rng) => createState(options.settings, options.seed ?? Math.floor(rng() * 2 ** 31), options.dealer ?? randomInt(rng, 4)),
  currentSeat: (s) => (s.result.kind === 'playing' ? s.turn : null),
  legalMoves: (s, seat) => {
    if (s.turn !== seat || s.result.kind !== 'playing') return [];
    if (s.phase === 'bidding') {
      const ok = allowedBids(s, seat);
      return [...(ok.nil ? [{ kind: 'bid' as const, n: 0 }] : []), ...ok.numbers.map((n) => ({ kind: 'bid' as const, n }))];
    }
    return legalCards(s, seat).map((card) => ({ kind: 'play' as const, card }));
  },
  applyMove: (s, seat, m) => applyMove(s, seat, m),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove,
};

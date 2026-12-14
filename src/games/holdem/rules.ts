import { randomInt, shuffle } from '../../engine/rng';
import type { AiLevel, Rng } from '../../engine/types';
import { rankOf, suitOf, type Card } from '../spades/rules';

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const DECK = ['S', 'H', 'D', 'C'].flatMap((suit) => RANKS.map((rank) => rank + suit));
const HAND_NAMES = ['High card', 'One pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
export const BUY_IN = 200;

export type PokerAction = 'fold' | 'check' | 'call' | 'raise';
export type Street = 'Pre-flop' | 'Flop' | 'Turn' | 'River';

export interface PokerSeat {
  chips: number;
  hand: Card[];
  paid: number;
  streetPaid: number;
  folded: boolean;
}

export interface PokerResult {
  showdown: boolean;
  payouts: number[];
  hands: (string | null)[];
}

export interface HoldemState {
  seats: PokerSeat[];
  dealer: number;
  turn: number | null;
  pending: number[];
  deck: Card[];
  board: Card[];
  street: Street;
  bets: number;
  price: number;
  result: PokerResult | null;
}

const funded = (s: PokerSeat) => !s.folded && s.chips > 0;
const inHand = (s: PokerSeat) => !s.folded;
const POT_ORDER: Street[] = ['Pre-flop', 'Flop', 'Turn', 'River'];

export function nextPokerSeat(after: number, seats: readonly number[], count: number): number | null {
  for (let distance = 1; distance <= count; distance++) {
    const seat = (after + distance) % count;
    if (seats.includes(seat)) return seat;
  }
  return null;
}

function after(afterSeat: number, seats: PokerSeat[], predicate: (seat: PokerSeat) => boolean) {
  return nextPokerSeat(afterSeat, seats.flatMap((seat, i) => predicate(seat) ? [i] : []), seats.length);
}

function pay(player: PokerSeat, amount: number) {
  return {
    ...player,
    chips: player.chips - amount,
    paid: player.paid + amount,
    streetPaid: player.streetPaid + amount,
  };
}

/** Five-card score, comparing category first and then all applicable tiebreakers. */
function scoreFive(cards: Card[]): number[] {
  const ranks = cards.map((card) => RANKS.indexOf(rankOf(card)) + 2).sort((a, b) => b - a);
  const groups = [...new Set(ranks)].map((r) => ({ rank: r, count: ranks.filter((rank) => rank === r).length }))
    .sort((a, b) => b.count - a.count || b.rank - a.rank);
  const [high, second] = groups;
  const flush = cards.every((card) => suitOf(card) === suitOf(cards[0]!));
  const straight = groups.length === 5
    ? ranks[0]! - ranks[4]! === 4 ? ranks[0]! : ranks.join(',') === '14,5,4,3,2' ? 5 : 0
    : 0;
  if (flush && straight) return [8, straight];
  if (high!.count === 4) return [7, high!.rank, second!.rank];
  if (high!.count === 3 && second!.count === 2) return [6, high!.rank, second!.rank];
  if (flush) return [5, ...ranks];
  if (straight) return [4, straight];
  if (high!.count === 3) return [3, ...groups.map((g) => g.rank)];
  if (high!.count === 2) return [second!.count === 2 ? 2 : 1, ...groups.map((g) => g.rank)];
  return [0, ...ranks];
}

export function comparePokerHands(a: readonly number[], b: readonly number[]): number {
  for (const [i, rank] of a.entries()) {
    const difference = rank - (b[i] ?? -1);
    if (difference) return difference;
  }
  return 0;
}

export function bestPokerHand(cards: Card[]): number[] {
  let best: number[] = [-1];
  for (let a = 0; a < cards.length - 4; a++)
    for (let b = a + 1; b < cards.length - 3; b++)
      for (let c = b + 1; c < cards.length - 2; c++)
        for (let d = c + 1; d < cards.length - 1; d++)
          for (let e = d + 1; e < cards.length; e++) {
            const hand = scoreFive([cards[a]!, cards[b]!, cards[c]!, cards[d]!, cards[e]!]);
            if (comparePokerHands(hand, best) > 0) best = hand;
          }
  return best;
}

function awardPots(state: HoldemState, showdown: boolean): HoldemState {
  const { seats, board, dealer } = state;
  const payouts = Array<number>(seats.length).fill(0);
  const rankings = seats.map((seat) => showdown && inHand(seat) ? bestPokerHand([...board, ...seat.hand]) : null);
  if (!showdown) {
    payouts[seats.findIndex(inHand)] = seats.reduce((sum, seat) => sum + seat.paid, 0);
  } else {
    // Each contribution level is a pot. A short all-in can win only the portion it matched.
    const levels = [...new Set(seats.map((s) => s.paid).filter((n) => n > 0))].sort((a, b) => a - b);
    let previous = 0;
    for (const level of levels) {
      const contributors = seats.flatMap((seat, i) => seat.paid >= level ? [i] : []);
      const layer = level - previous;
      previous = level;
      const candidates = contributors.filter((i) => rankings[i] !== null).sort((a, b) => comparePokerHands(rankings[b]!, rankings[a]!));
      if (!candidates.length) {
        for (const i of contributors) payouts[i]! += layer;
        continue;
      }
      const winners = candidates.filter((i) => comparePokerHands(rankings[i]!, rankings[candidates[0]!]!) === 0);
      const size = layer * contributors.length;
      let extra = size % winners.length;
      for (let offset = 1; offset <= seats.length; offset++) {
        const seat = (dealer + offset) % seats.length;
        if (winners.includes(seat)) payouts[seat]! += Math.floor(size / winners.length) + (extra-- > 0 ? 1 : 0);
      }
    }
  }
  return {
    ...state,
    turn: null,
    pending: [],
    seats: seats.map((seat, i) => ({ ...seat, chips: seat.chips + payouts[i]! })),
    result: { showdown, payouts, hands: rankings.map((score) => score ? HAND_NAMES[score[0]!]! : null) },
  };
}

function progress(state: HoldemState, last: number): HoldemState {
  if (state.seats.filter(inHand).length === 1) return awardPots(state, false);
  const active = state.seats.filter(funded).length;
  const pending = state.pending.filter((i) => funded(state.seats[i]!) &&
    (active > 1 || state.seats[i]!.streetPaid < state.price));
  const turn = nextPokerSeat(last, pending, state.seats.length);
  if (turn !== null) return { ...state, pending, turn };
  if (state.street === 'River') return awardPots(state, true);
  const amount = state.street === 'Pre-flop' ? 3 : 1;
  const seats = state.seats.map((s) => ({ ...s, streetPaid: 0 }));
  return progress({
    ...state,
    seats,
    board: [...state.board, ...state.deck.slice(1, 1 + amount)],
    deck: state.deck.slice(1 + amount),
    pending: seats.flatMap((s, i) => funded(s) ? [i] : []),
    street: POT_ORDER[POT_ORDER.indexOf(state.street) + 1]!,
    bets: 0,
    price: 0,
  }, state.dealer);
}

export function dealHoldem(chips: readonly number[], dealer: number, rng: Rng): HoldemState {
  const table = shuffle(DECK, rng);
  const eligible = chips.flatMap((stack, i) => stack > 0 ? [i] : []);
  if (eligible.length < 2 || !eligible.includes(dealer)) throw new Error('Need two funded players and an active dealer.');
  const seats: PokerSeat[] = chips.map((stack) => ({ chips: stack, paid: 0, streetPaid: 0, folded: stack === 0, hand: [] }));
  let cursor = 0;
  for (let round = 0; round < 2; round++) {
    for (let offset = 1; offset <= seats.length; offset++) {
      const seat = (dealer + offset) % seats.length;
      if (eligible.includes(seat)) seats[seat]!.hand.push(table[cursor++]!);
    }
  }
  // In heads-up the dealer posts small and acts first before the flop.
  const small = eligible.length === 2 ? dealer : after(dealer, seats, inHand)!;
  const big = after(small, seats, inHand)!;
  seats[small] = pay(seats[small]!, Math.min(5, seats[small]!.chips));
  seats[big] = pay(seats[big]!, Math.min(10, seats[big]!.chips));
  return progress({
    seats, dealer, turn: null, pending: eligible, deck: table.slice(cursor), board: [],
    street: 'Pre-flop', bets: 1, price: 10, result: null,
  }, big);
}

export function optionsForPoker(state: HoldemState) {
  if (state.turn === null) return [];
  const seat = state.seats[state.turn]!;
  const due = state.price - seat.streetPaid;
  const bank = (action: PokerAction, label: string, cost = 0) => ({ action, label, cost });
  const increment = state.street === 'Turn' || state.street === 'River' ? 20 : 10;
  const needed = due + increment;
  const options = [
    bank('fold', 'Fold'),
    due === 0 ? bank('check', 'Check') : bank('call', `Call ${Math.min(due, seat.chips)}${seat.chips <= due ? ' · All in' : ''}`, Math.min(due, seat.chips)),
  ];
  if (state.bets < 4 && seat.chips >= needed && state.seats.some((p, i) => i !== state.turn && funded(p))) {
    options.push(bank('raise', state.price ? `Raise to ${state.price + increment}` : `Bet ${increment}`, needed));
  }
  return options;
}

/** Estimate equity using only our cards and the public board, never the actual hidden cards or deck. */
export function choosePokerAction(state: HoldemState, level: AiLevel, rng: Rng): PokerAction {
  const options = optionsForPoker(state);
  if (state.turn === null || !options.length) throw new Error('No player to act.');
  const own = state.seats[state.turn]!.hand;
  const known = new Set([...own, ...state.board]);
  const remaining = DECK.filter((card) => !known.has(card));
  const opponents = state.seats.filter(inHand).length - 1;
  const samples = level === 'expert' ? 60 : level === 'challenging' ? 24 : 10;
  let share = 0;
  for (let sample = 0; sample < samples; sample++) {
    // Shuffle only enough cards for the rest of the board and the opponents' possible hands.
    const pool = [...remaining];
    const draws = 5 - state.board.length + 2 * opponents;
    for (let i = 0; i < draws; i++) {
      const j = i + randomInt(rng, pool.length - i);
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    const board = [...state.board, ...pool.slice(0, 5 - state.board.length)];
    const rank = bestPokerHand([...board, ...own]);
    let ties = 1;
    for (let i = 5 - state.board.length; i < draws; i += 2) {
      const comparison = comparePokerHands(rank, bestPokerHand([...board, pool[i]!, pool[i + 1]!]));
      if (comparison < 0) {
        ties = 0;
        break;
      }
      if (comparison === 0) ties++;
    }
    if (ties) share += 1 / ties;
  }
  const equity = share / samples;
  const stay = options[1]!;
  const pot = state.seats.reduce((sum, seat) => sum + seat.paid, 0);
  const raise = options.find((option) => option.action === 'raise');
  if (raise && equity >= 1 / (opponents + 1) + (level === 'simple' ? 0.30 : level === 'challenging' ? 0.19 : 0.12)) return 'raise';
  if (stay.action === 'check' || equity >= stay.cost / (pot + stay.cost) * (level === 'simple' ? 0.65 : 1)) return stay.action;
  return 'fold';
}

export function actInHoldem(state: HoldemState, action: PokerAction): HoldemState {
  const seat = state.turn;
  const option = optionsForPoker(state).find((entry) => entry.action === action);
  if (seat === null || !option) return state;
  const players = state.seats.map((player, i) => {
    if (i !== seat) return player;
    return action === 'fold' ? { ...player, folded: true } : pay(player, option.cost);
  });
  const raise = action === 'raise';
  return progress({
    ...state,
    seats: players,
    bets: state.bets + (raise ? 1 : 0),
    price: raise ? players[seat]!.streetPaid : state.price,
    pending: (raise ? players.flatMap((p, i) => funded(p) ? [i] : []) : state.pending).filter((i) => i !== seat),
  }, seat);
}

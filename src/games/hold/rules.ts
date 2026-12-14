import { randomInt, shuffle } from '../../engine/rng';
import type { AiLevel, Rng } from '../../engine/types';
import { SUIT_SYMBOL, rankOf, type Card } from '../spades/rules';
import { RANKS } from '../war/rules';

export type HoldPlayers = 3 | 4;
export type HoldRounds = 7 | 10;
export const HAND_SIZE = 13;
const standard = Object.keys(SUIT_SYMBOL).flatMap((suit) => RANKS.slice(1).map((rank) => rank + suit));
const jokers = ['BJ', 'BJ', 'LJ', 'LJ'];

export const strength = (card: Card) => {
  if (card === 'BJ') return RANKS.length + 1;
  if (card === 'LJ') return RANKS.length;
  return RANKS.indexOf(rankOf(card));
};

interface Press {
  seat: number;
  cards: number;
}

export interface HoldMatch {
  hands: Card[][];
  picks: (Card | null)[];
  scores: number[];
  pressed: boolean[];
  stake: Press | null;
  carry: number;
  round: number;
  rounds: HoldRounds;
}

export function dealMatch(players: HoldPlayers, rounds: HoldRounds, rng: Rng): HoldMatch {
  const shuffled = shuffle(standard, rng);
  const dealtJokers = shuffle(jokers, rng);
  const hands = Array.from({ length: players }, (_, seat) =>
    shuffle([...shuffled.slice(seat * 12, (seat + 1) * 12), dealtJokers[seat]!], rng));
  return {
    hands,
    picks: hands.map(() => null),
    scores: hands.map(() => 0),
    pressed: hands.map(() => false),
    stake: null,
    carry: 0,
    round: 1,
    rounds,
  };
}

export function lockCard(match: HoldMatch, seat: number, card: Card): HoldMatch {
  if (match.picks[seat] !== null || !match.hands[seat]?.includes(card)) return match;
  return {
    ...match,
    hands: match.hands.map((hand, i) => i === seat ? hand.filter((dealt) => dealt !== card) : hand),
    picks: match.picks.map((pick, i) => i === seat ? card : pick),
  };
}

export interface Showdown {
  cards: Card[];
  winner: number | null;
  pot: number;
  settled: Press | null;
  final: boolean;
  scores: number[];
}

export function resolveRound(match: HoldMatch): Showdown {
  const cards = match.picks.map((card) => {
    if (card === null) throw new Error('Every player must lock a card before revealing.');
    return card;
  });
  const top = Math.max(...cards.map(strength));
  const leaders = cards.flatMap((card, seat) => strength(card) === top ? [seat] : []);
  const winner = leaders.length === 1 ? leaders[0]! : null;
  const final = match.round === match.rounds;
  const pot = cards.length + match.carry;
  const scores = [...match.scores];
  if (winner !== null) scores[winner] = scores[winner]! + pot;
  // A tie returns a pressed pile to its owner. A winner takes it even if they did not press.
  if (match.stake) {
    const seat = winner ?? match.stake.seat;
    scores[seat] = scores[seat]! + match.stake.cards;
  }
  return { cards, winner, pot, final, settled: match.stake, scores };
}

export function canPress(match: HoldMatch, result: Showdown): boolean {
  return !result.final && result.winner !== null && !match.pressed[result.winner];
}

export function nextRound(match: HoldMatch, result: Showdown, press: boolean): HoldMatch {
  if (result.final) return match;
  const seat = result.winner;
  const stake = press && seat !== null && canPress(match, result) ? { seat, cards: result.pot } : null;
  return {
    ...match,
    round: match.round + 1,
    picks: match.hands.map(() => null),
    carry: seat === null ? result.pot : 0,
    scores: result.scores.map((score, i) => i === stake?.seat ? score - stake.cards : score),
    pressed: match.pressed.map((used, i) => used || i === stake?.seat),
    stake,
  };
}

/** Uses only the computer's hand and the public pot. Locked picks stay secret. */
export function chooseHoldCard(match: HoldMatch, seat: number, level: AiLevel, rng: Rng): Card {
  const hand = match.hands[seat]!;
  if (level === 'simple') return hand[randomInt(rng, hand.length)]!;
  const cards = [...hand].sort((a, b) => strength(a) - strength(b));
  const players = match.scores.length;
  const extra = match.carry + (match.stake?.cards ?? 0);
  if (level === 'challenging') return cards[extra >= players ? cards.length - 1 : Math.floor(cards.length * 0.65)]!;
  const catchUp = Math.max(...match.scores) > match.scores[seat]! + players;
  const remaining = match.rounds - match.round;
  const futureValue = remaining > 0 ? players * (catchUp ? 1.1 : 1.4) : 0;
  // Estimate the benefit of spending each rank now versus saving it for a later pot.
  const value = (card: Card) => {
    const rank = Math.min(1, strength(card) / (RANKS.length + 1));
    return (players + extra) * rank ** (players - 1) - futureValue * rank ** (players + 1);
  };
  return cards.reduce((best, card) => value(card) > value(best) ? card : best);
}

export function pressHoldPile(match: HoldMatch, result: Showdown, seat: number, level: AiLevel): boolean {
  if (level === 'simple' || !canPress(match, result)) return false;
  const behind = Math.max(...result.scores) - result.scores[seat]!;
  const strongest = Math.max(...match.hands[seat]!.map(strength));
  return strongest > RANKS.length - (level === 'expert' ? 1 : 0) && behind >= result.pot;
}

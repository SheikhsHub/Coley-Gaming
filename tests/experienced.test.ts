import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { GAMES } from '../src/games/catalog';
import { rewardMove, startChessClock, switchChessClock, timeLeft } from '../src/games/chess/clock';
import { actInHoldem, bestPokerHand, comparePokerHands, dealHoldem, optionsForPoker } from '../src/games/holdem/rules';

describe('Experienced Players', () => {
  it('lists the four intended games in order', () => {
    expect(GAMES.filter((g) => g.category === 'experienced').map((g) => g.name))
      .toEqual(['Spades', 'Hold’em', 'Hold or Release', 'Chess']);
  });

  it('charges the player through manual handoff and awards Press time once', () => {
    const clock = startChessClock(5, 0);
    const quiet = rewardMove(clock, 'press', false, 1000);
    expect(timeLeft(quiet, 'w', 2000)).toBe(328000);
    const capture = rewardMove(clock, 'press', true, 1000);
    const switched = switchChessClock(capture, 3000);
    expect(timeLeft(switched, 'w', 4500)).toBe(387000);
    expect(timeLeft(switched, 'b', 4500)).toBe(298500);
    expect(switchChessClock(startChessClock(10, 0), 600000).side).toBe('w');
  });

  it('ranks a wheel below a six-high straight and separates equal-ranked pairs', () => {
    const wheel = bestPokerHand(['AS','2D','3S','4H','5C','QD','JS']);
    const six = bestPokerHand(['2S','3D','4S','5H','6C','QD','JS']);
    const queenKicker = bestPokerHand(['7S','7D','QS','9H','6C','4D','3S']);
    const jackKicker = bestPokerHand(['7C','7H','JS','9D','6D','4H','3C']);
    expect(comparePokerHands(six, wheel)).toBeGreaterThan(0);
    expect(comparePokerHands(queenKicker, jackKicker)).toBeGreaterThan(0);
  });

  it('settles ordinary and uneven stacks without duplicated cards or lost chips', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const stacks = seed % 2 ? [4, 14, 70, 150] : [200, 200];
      const rng = seededRng(seed);
      let hand = dealHoldem(stacks, 0, rng);
      let moves = 0;
      for (; !hand.result && moves < 60; moves++) {
        const options = optionsForPoker(hand);
        expect(options.length).toBeGreaterThan(0);
        hand = actInHoldem(hand, options[Math.floor(rng() * options.length)]!.action);
      }
      expect(hand.result, `hand ${seed}`).toBeTruthy();
      expect(hand.seats.reduce((total, seat) => total + seat.chips, 0)).toBe(stacks.reduce((total, chips) => total + chips, 0));
      const cards = [...hand.board, ...hand.seats.flatMap((seat) => seat.hand)];
      expect(new Set(cards).size).toBe(cards.length);
    }
  });
});

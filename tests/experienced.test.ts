import { Chess } from 'chess.js';
import { chooseChessMove } from '../src/games/chess/computer';
import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { FLAGSHIP_GAMES, GAMES } from '../src/games/catalog';
import { rewardMove, startChessClock, switchChessClock, timeLeft } from '../src/games/chess/clock';
import { actInHoldem, choosePokerAction, bestPokerHand, comparePokerHands, dealHoldem, optionsForPoker } from '../src/games/holdem/rules';

describe('Experienced Players', () => {
  it('files Spades and Hold or Play under cards and keeps Chess in the main suite under board games', () => {
    const cat = (name: string) => GAMES.find((g) => g.name === name)!.category;
    expect([cat('Spades'), cat('Hold or Play'), cat('Chess')]).toEqual(['cards', 'cards', 'board']);
    expect(FLAGSHIP_GAMES.some((g) => g.id === 'chess')).toBe(true);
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

  it('keeps a legal Chess history and finds a mate with every computer difficulty', () => {
    const board = new Chess();
    for (const move of ['f3', 'e5', 'g4']) board.move(move);
    for (const level of ['simple', 'challenging', 'expert'] as const) {
      expect(chooseChessMove(board, level, seededRng(4))?.san).toBe('Qh4#');
      expect(board.history()).toEqual(['f3', 'e5', 'g4']);
    }
  });

  it('chooses legal Hold’em actions without consulting the hidden deck or another hand', () => {
    const game = dealHoldem([200, 200], 0, seededRng(7));
    const next = { ...game, deck: [], seats: game.seats.map((seat, i) => i === game.turn ? seat : { ...seat, hand: ['AS', 'AS'] }) };
    for (const level of ['simple', 'challenging', 'expert'] as const) {
      const action = choosePokerAction(game, level, seededRng(10));
      expect(optionsForPoker(game).map((option) => option.action)).toContain(action);
      expect(choosePokerAction(next, level, seededRng(10))).toBe(action);
    }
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

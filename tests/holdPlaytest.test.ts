import { seededRng } from '../src/engine/rng';
import { canPress, dealMatch, lockCard, nextRound, resolveRound, strength } from '../src/games/hold/rules';

describe('Hold or Play rules', () => {
  it.each([3, 4] as const)('deals 13 cards with one random joker to each of %i seats', (players) => {
    const match = dealMatch(players, 10, seededRng(23));
    expect(match.hands).toHaveLength(players);
    for (const hand of match.hands) {
      expect(hand).toHaveLength(13);
      expect(hand.filter((c) => ['BJ', 'LJ'].includes(c))).toHaveLength(1);
      expect(hand.some((c) => c.startsWith('2'))).toBe(false);
    }
    expect(new Set(match.hands.flat().filter((c) => !['BJ', 'LJ'].includes(c))).size).toBe(players * 12);
    expect(dealMatch(players, 7, seededRng(8)).hands).not.toEqual(match.hands);
    expect(strength('BJ')).toBeGreaterThan(strength('LJ'));
    expect(strength('LJ')).toBeGreaterThan(strength('AS'));
  });

  it('requires each player to lock a card from their own hand and uses it only once', () => {
    const match = { ...dealMatch(3, 10, seededRng(3)), hands: [['KS', 'QS'], ['AH'], ['8D']] };
    expect(lockCard(match, 0, 'AH')).toBe(match);
    const locked = lockCard(match, 0, 'KS');
    expect(locked.hands[0]).toEqual(['QS']);
    expect(lockCard(locked, 0, 'QS')).toBe(locked);
    expect(() => resolveRound(locked)).toThrow(/Every player/);
    const result = resolveRound(lockCard(lockCard(locked, 1, 'AH'), 2, '8D'));
    expect(result).toMatchObject({ winner: 1, pot: 3, scores: [0, 3, 0] });
  });

  it('lets a winner risk a pile once and transfers it to the next winner', () => {
    const initial = { ...dealMatch(3, 10, seededRng(1)), picks: ['AS', 'KS', '9D'] };
    const win = resolveRound(initial);
    const pressed = nextRound(initial, win, true);
    expect(pressed).toMatchObject({ scores: [0, 0, 0], pressed: [true, false, false], stake: { seat: 0, cards: 3 } });
    expect(resolveRound({ ...pressed, picks: ['9S', 'QD', '8C'] }).scores).toEqual([0, 6, 0]);
    const winAgain = resolveRound({ ...pressed, picks: ['QS', '9D', '8C'] });
    expect(winAgain.scores).toEqual([6, 0, 0]);
    expect(canPress(pressed, winAgain)).toBe(false);
  });

  it('returns a stake on a tie, carries only the new cards, and ends at round seven', () => {
    const initial = { ...dealMatch(3, 7, seededRng(1)), round: 6, picks: ['AS', 'KS', '9D'] };
    const pressed = nextRound(initial, resolveRound(initial), true);
    const last = resolveRound({ ...pressed, picks: ['KS', 'KD', '8C'] });
    expect(last).toMatchObject({ winner: null, pot: 3, final: true, scores: [3, 0, 0] });
    const middle = { ...pressed, round: 4, picks: ['KS', 'KD', '8C'] };
    const carried = nextRound(middle, resolveRound(middle), false);
    expect(carried).toMatchObject({ carry: 3, stake: null, scores: [3, 0, 0] });
    expect(resolveRound({ ...carried, picks: ['QS', '9D', '8C'] }).scores).toEqual([9, 0, 0]);
  });
});

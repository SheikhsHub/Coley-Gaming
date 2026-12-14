import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { settleRoll, stashRules } from '../src/games/stash/rules';
import { fiveRules } from '../src/games/fivedice/rules';
import { solitaireRules } from '../src/games/solitaire/rules';

describe('Left, Right, Stash It', () => {
  const start = stashRules.setup(4, {}, seededRng(3));
  it('moves one dollar per die exactly as described', () => {
    expect(settleRoll(start, ['L', 'L', 'R']).cash).toEqual([17, 21, 20, 22]);
    expect(settleRoll(start, ['L', 'R', 'S'])).toMatchObject({ cash: [17, 21, 20, 21], pot: 1 });
    expect(settleRoll(start, ['L', 'R', '•'])).toMatchObject({ cash: [18, 21, 20, 21], pot: 0 });
  });
  it('revives a $0 neighbor and limits funded dice', () => {
    const start = { cash: [2, 0, 18], turn: 0, pot: 40, last: null };
    const after = settleRoll(start, ['R', '•']);
    expect(after.cash).toEqual([1, 1, 18]);
    expect(after.turn).toBe(1);
    expect(() => settleRoll(start, ['R', '•', 'S'])).toThrow();
  });
  it('finds the winner without duplicating the pot or their balance', () => {
    const after = settleRoll({ cash: [1, 0, 9], turn: 0, pot: 50, last: null }, ['S']);
    expect(stashRules.status(after)).toEqual({ kind: 'won', winners: [2] });
    expect(after.pot + after.cash[2]!).toBe(60);
    expect(stashRules.legalMoves(after, 2)).toEqual([]);
  });
});

describe('Five Dice', () => {
  const rng = seededRng(12);
  it('keeps held dice and limits the turn to three rolls', () => {
    let s = fiveRules.setup(2, {}, rng);
    expect(() => fiveRules.applyMove(s, 0, { kind: 'roll', keep: 1 }, rng)).toThrow();
    s = fiveRules.applyMove(s, 0, { kind: 'roll', keep: 0 }, rng).state;
    const first = s.dice[0];
    s = fiveRules.applyMove(s, 0, { kind: 'roll', keep: 1 }, rng).state;
    expect(s.dice[0]).toBe(first);
    s = fiveRules.applyMove(s, 0, { kind: 'roll', keep: 1 }, rng).state;
    expect(() => fiveRules.applyMove(s, 0, { kind: 'roll', keep: 1 }, rng)).toThrow();
    const after = fiveRules.applyMove(s, 0, { kind: 'score', row: 7 }, rng).state;
    expect(after.scores[0]![7]).toBe(s.dice.reduce((x, y) => x + y, 0));
    expect(after.turn).toBe(1);
  });
});

describe('Solitaire', () => {
  const rng = seededRng(2);
  it('deals 28 cards into seven columns and cycles the other 24 in order', () => {
    const initial = solitaireRules.setup(1, {}, rng);
    expect(initial.tableau.map(col => col.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(initial.tableau.flat().filter(card => card.up)).toHaveLength(7);
    let s = initial;
    for (let i = 0; i <= 24; i++) s = solitaireRules.applyMove(s, 0, { kind: 'draw' }, rng).state;
    expect(s.stock).toEqual(initial.stock);
    expect(s.waste).toEqual([]);
  });
  it('places an ace and reveals the covered tableau card', () => {
    const covered = { rank: 6, suit: 3, up: false };
    const ace = { rank: 1, suit: 0, up: true };
    const s = { tableau: [[covered, ace]], foundations: [[], [], [], []], stock: [], waste: [] };
    const after = solitaireRules.applyMove(s, 0, { kind: 'move', from: { pile: 'tableau', column: 0, index: 1 }, to: { pile: 'foundation', column: 0 } }, rng).state;
    expect(after.foundations[0]).toEqual([ace]);
    expect(after.tableau[0]).toEqual([{ ...covered, up: true }]);
    expect(s.tableau[0]).toEqual([covered, ace]);
  });
});

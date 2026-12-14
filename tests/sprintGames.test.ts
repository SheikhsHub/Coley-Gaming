import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { stashRules, type StashFace, type StashState } from '../src/games/stash/rules';
import { fiveRules } from '../src/games/fivedice/rules';
import { solitaireRules } from '../src/games/solitaire/rules';

describe('Left, Right, Stash It', () => {
  const draw = (s: StashState, faces: StashFace[]) => {
    const values = { L: 0, R: 0.2, S: 0.4, '•': 0.6 };
    let next = 0;
    return stashRules.applyMove(s, s.turn, 'roll', () => values[faces[next++]!]).state;
  };
  const move = (s: StashState, die: number) => stashRules.applyMove(s, s.turn, { kind: 'deliver', die }, seededRng(1)).state;
  const end = (s: StashState) => stashRules.applyMove(s, s.turn, 'end-turn', seededRng(1)).state;
  const start = stashRules.setup(4, {}, seededRng(3));

  it('shows the roll before moving cash and makes the player give or keep each dollar', () => {
    const rolled = draw(start, ['L', 'R', 'S']);
    expect(rolled).toMatchObject({ cash: [20, 20, 20, 20], pot: 0, turn: 0, delivered: [false, false, false] });
    expect(() => end(rolled)).toThrow();
    expect(() => stashRules.applyMove(rolled, 1, { kind: 'deliver', die: 0 }, seededRng(1))).toThrow();
    const paid = move(rolled, 2);
    expect(paid).toMatchObject({ cash: [19, 20, 20, 20], pot: 1, turn: 0 });
    expect(() => move(paid, 2)).toThrow();
    const ready = move(move(paid, 1), 0);
    expect(ready).toMatchObject({ cash: [17, 21, 20, 21], pot: 1, turn: 0 });
    expect(end(ready).turn).toBe(1);
  });

  it('revives a $0 neighbor, keeps a dot, and limits the roll to the balance', () => {
    const state = { cash: [2, 0, 18], turn: 0, pot: 40, last: null };
    const rolled = draw(state, ['R', '•']);
    expect(rolled.last?.faces).toEqual(['R', '•']);
    const paid = move(move(rolled, 0), 1);
    expect(paid.cash).toEqual([1, 1, 18]);
    expect(end(paid).turn).toBe(1);
  });

  it('keeps the last transfer visible before awarding the pot', () => {
    const rolled = draw({ cash: [1, 0, 9], turn: 0, pot: 50, last: null }, ['S']);
    const paid = move(rolled, 0);
    expect(stashRules.status(paid)).toEqual({ kind: 'playing' });
    const after = end(paid);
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

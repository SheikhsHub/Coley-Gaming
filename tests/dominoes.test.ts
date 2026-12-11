import { describe, expect, it } from 'vitest';
import { applyMove, chooseMove, createState, teamOf, dominoRules, ends, legalMoves, makeSet, onTimeout, redactDominoes, type DominoState } from '../src/games/dominoes/rules';
import { seededRng } from '../src/engine/rng';

const r = () => seededRng(1);
const base = (hands: string[][], patch: Partial<DominoState> = {}): DominoState => ({
  players: hands.length, target: 3, partners: false, hands, boneyard: [], line: [], turn: 0, mustOpen: null, wins: hands.map(() => 0), slams: hands.map(() => 2), handNo: 1, passes: 0, lastHand: null, result: { kind: 'playing' }, ...patch,
});

describe('Dominoes', () => {
  it('28 tiles; 7 each; four players means no boneyard; the double six opens', () => {
    expect(makeSet()).toHaveLength(28);
    const s = createState(4, {}, r());
    expect(s.hands.map((h) => h.length)).toEqual([7, 7, 7, 7]);
    expect(s.boneyard).toHaveLength(0);
    expect(s.mustOpen).toBe('6-6');
    expect(s.hands[s.turn]).toContain('6-6');
    expect(legalMoves(s, s.turn)).toEqual([{ tile: '6-6', end: 'R' }]);
    expect(createState(2, {}, r()).boneyard).toHaveLength(14);
  });

  it('tiles must match an open end and are turned to fit', () => {
    let s = base([['1-3', '2-2'], ['5-6', '6-4']], { line: [{ a: 3, b: 5, tile: '3-5' }], turn: 1 });
    expect(legalMoves(s, 1)).toEqual([{ tile: '5-6', end: 'R' }]);
    s = applyMove(s, 1, { tile: '5-6', end: 'R' }, r()).state;
    expect(ends(s)).toEqual([3, 6]);
    expect(s.turn).toBe(0);
    expect(() => applyMove(s, 0, { tile: '1-3', end: 'R' }, r())).toThrow();
    s = applyMove(s, 0, { tile: '1-3', end: 'L' }, r()).state;
    expect(s.line[0]).toMatchObject({ a: 1, b: 3 });
  });

  it('domino wins the hand and deals the next one, led by the winner', () => {
    const s = base([['3-5'], ['1-1', '2-2']], { line: [{ a: 5, b: 5, tile: '5-5' }] });
    const t = applyMove(s, 0, { tile: '3-5', end: 'R' }, r());
    expect(t.state.wins).toEqual([1, 0]);
    expect(t.state.handNo).toBe(2);
    expect(t.state.line).toHaveLength(0);
    expect(t.state.turn).toBe(0);
    expect(t.events.some((e) => e.kind === 'hand')).toBe(true);
  });

  it('a blocked hand goes to the lowest pip count; reaching the target wins', () => {
    // Nobody can play on 6s: seat 1 has fewer pips.
    const s = base([['6-0', '4-4'], ['1-1', '2-3']], { line: [{ a: 6, b: 6, tile: '6-6' }], hands: [['6-0', '4-4'], ['1-1', '2-3']], wins: [0, 2] });
    const t = applyMove(s, 0, { tile: '6-0', end: 'R' }, r());
    expect(t.events.filter((e) => e.kind === 'pass').length).toBeGreaterThanOrEqual(2);
    expect(t.state.result).toEqual({ kind: 'won', winners: [1] });
  });

  it('six love is the default; partners only with four players', () => {
    expect(createState(4, {}, r()).target).toBe(6);
    expect(createState(4, {}, r()).partners).toBe(false);
    expect(createState(4, { partners: true }, r()).partners).toBe(true);
    expect(createState(3, { partners: true }, r()).partners).toBe(false);
    expect(teamOf({ partners: true }, 3)).toEqual([1, 3]);
    expect(teamOf({ partners: false }, 3)).toEqual([3]);
  });

  it('partners: a domino scores for both partners, and reaching the target wins as a team', () => {
    const line = [{ a: 5, b: 5, tile: '5-5' }];
    const hands = [['1-1', '0-0'], ['3-5'], ['2-2', '0-1'], ['4-4', '0-2']];
    const t = applyMove(base(hands, { partners: true, line, turn: 1, wins: [0, 2, 0, 2] }), 1, { tile: '3-5', end: 'R' }, r());
    expect(t.state.wins).toEqual([0, 3, 0, 3]);
    expect(t.state.result).toEqual({ kind: 'won', winners: [1, 3] });
  });

  it('partners: a blocked tie between teammates still wins; across teams it wins nobody', () => {
    const line = [{ a: 6, b: 6, tile: '6-6' }];
    // Seat 0 plays 5-6; nobody can play on 5 or 6. Seats 1 and 3 tie at 2 pips.
    const team = base([['5-6', '4-4'], ['1-1'], ['3-3'], ['0-2']], { partners: true, line });
    expect(applyMove(team, 0, { tile: '5-6', end: 'R' }, r()).state.wins).toEqual([0, 1, 0, 1]);
    // Seats 1 and 2 (opposite teams) tie at 2 pips.
    const split = base([['5-6', '4-4'], ['1-1'], ['0-2'], ['3-3']], { partners: true, line });
    expect(applyMove(split, 0, { tile: '5-6', end: 'R' }, r()).state.wins).toEqual([0, 0, 0, 0]);
  });

  it('each player gets two slams a game; a slam plays like any tile and is announced', () => {
    expect(createState(3, {}, r()).slams).toEqual([2, 2, 2]);
    const s = base([['1-3', '2-2'], ['5-6', '6-4']], { line: [{ a: 3, b: 5, tile: '3-5' }], turn: 1, slams: [2, 1] });
    const t = applyMove(s, 1, { tile: '5-6', end: 'R', slam: true }, r());
    expect(t.state.slams).toEqual([2, 0]);
    expect(t.events[0]).toMatchObject({ kind: 'play', seat: 1, slam: true });
    expect(ends(t.state)).toEqual([3, 6]);
    const back = applyMove(t.state, 0, { tile: '1-3', end: 'L' }, r()).state;
    expect(() => applyMove(back, 1, { tile: '6-4', end: 'R', slam: true }, r())).toThrow('No slams left.');
  });

  it('the challenging computer slams its last tile', () => {
    const s = base([['3-5'], ['1-1', '2-2']], { line: [{ a: 5, b: 5, tile: '5-5' }] });
    expect(chooseMove(s, 0, 'challenging', r())).toMatchObject({ tile: '3-5', slam: true });
    expect(chooseMove({ ...s, slams: [0, 2] }, 0, 'challenging', r()).slam).toBeUndefined();
  });

  it('with a boneyard you draw until you can play', () => {
    const s = base([['1-1', '5-6'], ['2-2']], { boneyard: ['3-3', '0-1', '4-4'], line: [{ a: 0, b: 0, tile: '0-0' }], hands: [['5-6'], ['2-2']], players: 2 });
    // Seat 0 cannot play on 0s: draws 3-3, then 0-1, then can play.
    const t = applyMove({ ...s, turn: 1, hands: [['5-6', '1-1'], ['0-2', '4-5']] }, 1, { tile: '0-2', end: 'R' }, r());
    expect(t.state.turn).toBe(0);
    expect(t.events.filter((e) => e.kind === 'draw')).toHaveLength(2);
    expect(t.state.hands[0]).toContain('0-1');
  });

  it('timeout passes; the forced opener is played for you', () => {
    const s = createState(4, {}, r());
    expect(onTimeout(s, s.turn).state.line).toHaveLength(1);
  });

  it('computer games finish with all tiles accounted for; redaction hides other hands', () => {
    const g = seededRng(4);
    for (const n of [2, 3, 4])
      for (let k = 0; k < 6; k++) {
        let s = dominoRules.setup(n, { target: 3 }, g);
        for (let i = 0; i < 5000 && s.result.kind === 'playing'; i++) {
          expect(s.hands.flat().length + s.boneyard.length + s.line.length).toBe(28);
          s = applyMove(s, s.turn, chooseMove(s, s.turn, k % 2 ? 'challenging' : 'simple', g), g).state;
        }
        expect(s.result.kind).toBe('won');
        expect(Math.max(...s.wins)).toBe(3);
      }
    const s = createState(3, {}, r());
    const v = redactDominoes(s, 2, '??');
    expect(v.hands[2]).toEqual(s.hands[2]);
    expect([...v.hands[0]!, ...v.hands[1]!, ...v.boneyard].every((t) => t === '??')).toBe(true);
  });
});

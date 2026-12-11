import { describe, expect, it } from 'vitest';
import { afterEach } from 'vitest';
import { applyMove, createState, redactWar, setWarClock, warLength, warRules, type WarState } from '../src/games/war/rules';
import { seededRng } from '../src/engine/rng';

const flip = (s: WarState) => applyMove(s, s.turn, { kind: 'flip' }, seededRng(1));
const base = (piles: string[][], patch: Partial<WarState> = {}): WarState => ({
  length: 'full', endsAt: null, piles, pot: [], up: piles.map(() => null), contenders: piles.flatMap((p, i) => (p.length ? [i] : [])), wars: 0, turn: 0, battles: 0, last: null, result: { kind: 'playing' }, ...patch,
});
const total = (s: WarState) => s.piles.flat().length + s.pot.length;

describe('War', () => {
  it('deals evenly: 26 each for two, 17 each for three, 13 each for four', () => {
    const r = seededRng(2);
    expect(createState(2, {}, r).piles.map((p) => p.length)).toEqual([26, 26]);
    expect(createState(3, {}, r).piles.map((p) => p.length)).toEqual([17, 17, 17]);
    expect(createState(4, {}, r).piles.map((p) => p.length)).toEqual([13, 13, 13, 13]);
  });

  it('highest card takes both', () => {
    let s = base([['KS', '2H'], ['9C', '3D']]);
    s = flip(s).state;
    expect(s.turn).toBe(1);
    const t = flip(s);
    expect(t.state.piles[0]).toHaveLength(3);
    expect(t.state.piles[1]).toHaveLength(1);
    expect(t.state.last).toMatchObject({ winner: 0, size: 2, wars: 0 });
  });

  it('a tie is war: three down, one up, winner takes all ten', () => {
    let s = base([['7S', '2H', '3H', '4H', 'AS', '5C'], ['7C', '2D', '3D', '4D', 'KD', '6C']]);
    s = flip(flip(s).state).state;
    expect(s.wars).toBe(1);
    s = flip(s).state;
    const t = flip(s);
    expect(t.events.some((e) => e.kind === 'battle')).toBe(true);
    expect(t.state.last).toMatchObject({ winner: 0, size: 10, wars: 1 });
    expect(t.state.piles[0]).toHaveLength(11);
    expect(t.state.piles[1]).toEqual(['6C']);
  });

  it('a tied player with no cards left loses the war; one player left wins the game', () => {
    let s = base([['7S'], ['7C', 'KD']]);
    s = flip(flip(s).state).state;
    expect(s.result).toEqual({ kind: 'won', winners: [1] });
    expect(s.piles[1]).toHaveLength(3);
  });

  afterEach(() => setWarClock(() => Date.now()));

  it('timed game: the battle in progress finishes after time is up, then most cards wins', () => {
    let t = 1_000_000;
    setWarClock(() => t);
    const r = seededRng(7);
    expect(warLength('quick')).toBe('15');
    expect(warLength('60')).toBe('60');
    for (const n of [2, 3, 4]) {
      let s = warRules.setup(n, { length: '15' }, r);
      expect(s.endsAt).toBe(t + 15 * 60_000);
      const start = total(s);
      // Ten battles, then the clock passes the end.
      while (s.battles < 10) s = applyMove(s, s.turn, { kind: 'flip' }, r).state;
      t += 15 * 60_000;
      expect(s.result.kind).toBe('playing');
      while (s.result.kind === 'playing') s = applyMove(s, s.turn, { kind: 'flip' }, r).state;
      expect(s.battles).toBe(11);
      expect(total(s)).toBe(start);
      const most = Math.max(...s.piles.map((p) => p.length));
      expect(s.result.kind === 'won' && s.result.winners.every((w) => s.piles[w]!.length === most)).toBe(true);
    }
    let f = warRules.setup(2, { length: 'full' }, r);
    expect(f.endsAt).toBeNull();
    while (f.result.kind === 'playing') f = applyMove(f, f.turn, { kind: 'flip' }, r).state;
    expect(total(f)).toBe(52);
  });

  it('timeout flips for you; redaction hides pile order and face-down cards', () => {
    const s = createState(2, {}, seededRng(3));
    expect(warRules.onTimeout(s, 0).state.up[0]).toBe(s.piles[0]![0]);
    const v = redactWar(s, '??');
    expect(v.piles.flat().every((c) => c === '??')).toBe(true);
    expect(v.piles[0]).toHaveLength(26);
  });
});

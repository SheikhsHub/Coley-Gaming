import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { PUZZLES } from '../src/games/hiddenlink/puzzles';
import { applyMove, atOf, canMove, createState, hiddenLinkRules, lastGroup, onTimeout, puzzleOf, type HiddenLinkState } from '../src/games/hiddenlink/rules';

const r = () => seededRng(21);
const grp = (g: number) => ({ kind: 'group' as const, tiles: [g * 3, g * 3 + 1, g * 3 + 2] });

describe('Hidden Link', () => {
  it('has twelve unique tiles in four groups of three with four different links, for every puzzle', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(40);
    for (const p of PUZZLES) {
      expect(p.groups).toHaveLength(4);
      for (const g of p.groups) expect(g.items).toHaveLength(3);
      const items = p.groups.flatMap((g) => g.items.map((i) => i.trim().toLowerCase()));
      expect(new Set(items).size).toBe(12);
      expect(new Set(p.groups.map((g) => g.link.toLowerCase())).size).toBe(4);
    }
    const s = createState(2, {}, r());
    expect([...s.boards[0]!.order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('climbs in difficulty and gives decoy links from other puzzles', () => {
    const s = createState(2, { puzzles: 6 }, r());
    const vs = s.boards.slice(0, 6).map((b) => PUZZLES[b.p]!.v);
    expect([...vs].sort((a, b) => a - b)).toEqual(vs);
    const own = puzzleOf(s).groups.map((g) => g.link);
    for (const d of s.boards[0]!.decoys) expect(own).not.toContain(d);
  });

  it('scores a group, docks a wrong one, sits that player out and frees everyone when all have tried', () => {
    let s = createState(3, {}, r());
    const v = puzzleOf(s).v;
    s = applyMove(s, 0, { kind: 'group', tiles: [0, 1, 3] }, r()).state;
    expect(s.scores[0]).toBe(-v / 2);
    expect(canMove(s, 0)).toBe(false);
    s = applyMove(s, 1, { kind: 'group', tiles: [0, 1, 4] }, r()).state;
    s = applyMove(s, 2, { kind: 'group', tiles: [0, 1, 5] }, r()).state;
    expect(s.locked).toEqual([]);
    s = applyMove(s, 2, grp(1), r()).state;
    expect(s.scores[2]).toBe(v - v / 2);
    expect(() => applyMove(s, 0, grp(1), r())).toThrow();
  });

  it('moves on when everyone still in passes in a row; a real try in between resets the passes', () => {
    let s = createState(3, {}, r());
    s = applyMove(s, 0, { kind: 'pass' }, r()).state;
    s = applyMove(s, 1, { kind: 'pass' }, r()).state;
    expect(s.idx).toBe(0);
    s = applyMove(s, 2, grp(0), r()).state; // found a group: passes start over
    s = applyMove(s, 0, { kind: 'pass' }, r()).state;
    s = applyMove(s, 1, { kind: 'pass' }, r()).state;
    expect(s.idx).toBe(0);
    s = applyMove(s, 2, { kind: 'pass' }, r()).state;
    expect(s.idx).toBe(1);
    expect(s.last).toMatchObject({ linker: null, solved: [{ g: 0, seat: 2 }] });
    expect(s.passed).toEqual([]);
    // A player who is sat out does not need to pass: the others passing is enough.
    s = applyMove(s, 0, { kind: 'group', tiles: [0, 1, 3] }, r()).state;
    s = applyMove(s, 1, { kind: 'pass' }, r()).state;
    s = applyMove(s, 2, { kind: 'pass' }, r()).state;
    expect(s.idx).toBe(2);
  });

  it('asks for the fourth link after three groups and pays half', () => {
    let s = createState(2, {}, r());
    const v = puzzleOf(s).v;
    s = applyMove(s, 0, grp(0), r()).state;
    s = applyMove(s, 1, grp(2), r()).state;
    expect(s.phase).toBe('groups'); // two found: still hunting
    s = applyMove(s, 1, grp(3), r()).state;
    expect(s.phase).toBe('link');
    expect(lastGroup(s)).toBe(1);
    expect(() => applyMove(s, 0, { kind: 'group', tiles: [3, 4, 5] } as never, r())).toThrow();
    const real = puzzleOf(s).groups[1]!.link;
    expect(s.options).toContain(real);
    const wrong = s.options.find((o) => o !== real)!;
    s = applyMove(s, 0, { kind: 'link', pick: wrong }, r()).state;
    expect(canMove(s, 0)).toBe(false);
    const t = applyMove(s, 1, { kind: 'link', pick: real }, r()).state;
    expect(t.scores).toEqual([v, 2 * v + v / 2]);
    expect(t.last!.solved.map((f) => f.g).sort()).toEqual([0, 1, 2, 3]);
    expect(t.idx).toBe(1);
  });

  it('rejects stale moves, scores nothing on timeout, and goes to sudden death on a tie', () => {
    let s = createState(2, { puzzles: 4 }, r());
    const old = atOf(s);
    s = applyMove(s, 0, grp(0), r()).state;
    expect(() => applyMove(s, 1, { ...grp(1), at: old }, r())).toThrow(/Too late/);
    let u: HiddenLinkState = { ...createState(3, { puzzles: 4 }, r()), idx: 3, scores: [400, 400, 0] };
    u = onTimeout(u).state;
    expect(u.inPlay).toEqual([0, 1]);
    expect(u.result.kind).toBe('playing');
  });

  it('computers finish games', () => {
    for (const level of ['simple', 'challenging'] as const) {
      const rng = seededRng(6);
      let g = hiddenLinkRules.setup(4, { puzzles: 6 }, rng);
      for (let n = 0; n < 5000 && g.result.kind === 'playing'; n++) {
        const seat = hiddenLinkRules.currentSeat(g)!;
        g = hiddenLinkRules.applyMove(g, seat, hiddenLinkRules.chooseMove(g, seat, level, rng), rng).state;
      }
      expect(g.result.kind).toBe('won');
    }
  });
});

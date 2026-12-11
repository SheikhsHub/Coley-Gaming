import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { EVENTS } from '../src/games/timecapsule/events';
import { applyMove, createState, fits, onTimeout, timelineRules, yearOf, type TimelineState } from '../src/games/timeline/rules';

const r = () => seededRng(31);
const goodGap = (s: TimelineState) => Array.from({ length: s.line.length + 1 }, (_, g) => g).find((g) => fits(s.line, g, s.card))!;
const badGap = (s: TimelineState) => Array.from({ length: s.line.length + 1 }, (_, g) => g).find((g) => !fits(s.line, g, s.card));

describe('Timeline Wars', () => {
  it('fits equal years on either side', () => {
    const a = EVENTS.findIndex((e) => e.y === 1995);
    const b = EVENTS.findIndex((e, i) => e.y === 1995 && i !== a);
    expect(fits([a], 0, b)).toBe(true);
    expect(fits([a], 1, b)).toBe(true);
  });

  it('pots a right card, banks it, and passes the turn', () => {
    let s = createState(2, {}, r());
    const v = EVENTS[s.card]!.v;
    s = applyMove(s, 0, { kind: 'place', gap: goodGap(s) }).state;
    expect(s.phase).toBe('decide');
    expect(s.line).toHaveLength(2);
    s = applyMove(s, 0, { kind: 'bank' }).state;
    expect(s.scores).toEqual([v, 0]);
    expect(s.turn).toBe(1);
    expect(() => applyMove(s, 0, { kind: 'place', gap: 0 })).toThrow();
  });

  it('loses the pot on a miss after pushing, and keeps the timeline in year order', () => {
    let s = createState(2, {}, r());
    s = applyMove(s, 0, { kind: 'place', gap: goodGap(s) }).state;
    s = applyMove(s, 0, { kind: 'push' }).state;
    for (let k = 0; k < 20 && badGap(s) === undefined; k++) s = { ...s, card: s.deck[s.next + k]! };
    s = applyMove(s, 0, { kind: 'place', gap: badGap(s)! }).state;
    expect(s.scores).toEqual([0, 0]);
    expect(s.turn).toBe(1);
    const ys = s.line.map(yearOf);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
  });

  it('treats a timeout as a miss, or a bank when deciding, and ends after every turn', () => {
    let s = createState(2, { turns: 4 }, r());
    s = onTimeout(s).state;
    expect(s.turn).toBe(1);
    s = applyMove(s, 1, { kind: 'place', gap: goodGap(s) }).state;
    const pot = s.pot;
    s = onTimeout(s).state;
    expect(s.scores[1]).toBe(pot);
    for (let n = 0; n < 6; n++) s = onTimeout(s).state;
    expect(s.result.kind).toBe('won');
  });

  it('rejects a late tap and computers finish games', () => {
    let s = createState(2, {}, r());
    s = applyMove(s, 0, { kind: 'place', gap: goodGap(s), at: '0:0:place' }).state;
    expect(() => applyMove(s, 0, { kind: 'bank', at: '0:0:place' })).toThrow(/Too late/);
    for (const level of ['simple', 'challenging'] as const) {
      const rng = seededRng(8);
      let g = timelineRules.setup(4, { turns: 6 }, rng);
      for (let n = 0; n < 2000 && g.result.kind === 'playing'; n++) {
        const seat = timelineRules.currentSeat(g)!;
        g = timelineRules.applyMove(g, seat, timelineRules.chooseMove(g, seat, level, rng), rng).state;
      }
      expect(g.result.kind).toBe('won');
    }
  });
});

import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { EVENTS } from '../src/games/timecapsule/events';
import { applyMove, createState, eventOf, onTimeout, redactTimeCapsule, timeCapsuleRules, yearRange, type TimeCapsuleState } from '../src/games/timecapsule/rules';

const r = () => seededRng(7);

describe('Time Capsule', () => {
  it('has clean events', () => {
    expect(EVENTS.length).toBeGreaterThan(300);
    for (const e of EVENTS) {
      expect([200, 400, 600]).toContain(e.v);
      expect(e.y).toBeGreaterThanOrEqual(1980);
      expect(e.y).toBeLessThanOrEqual(2025);
    }
    expect(EVENTS.some((e) => /dies|killed|Obama|Clinton/.test(e.t))).toBe(false);
  });

  it('keeps an era to its own events', () => {
    const s = createState(2, { era: 'now', events: 8 }, r());
    expect(s.deck.every((i) => EVENTS[i]!.era === 'now')).toBe(true);
    expect(s.total).toBe(8);
    expect(yearRange('now')[0]).toBeGreaterThanOrEqual(2010);
  });

  it('pays the closest guess, doubles an exact year, and hides years until the reveal', () => {
    let s = createState(3, { events: 12 }, r());
    const y = eventOf(s).y;
    const v = eventOf(s).v;
    s = applyMove(s, 0, { kind: 'guess', year: y - 3 }).state;
    expect(redactTimeCapsule(s, 1, false).guesses).toEqual([null, null, null]);
    expect(redactTimeCapsule(s, 0, false).guesses[0]).toBe(y - 3);
    s = applyMove(s, 1, { kind: 'guess', year: y }).state;
    const t = applyMove(s, 2, { kind: 'guess', year: y + 1 });
    expect(t.events.some((e) => e.kind === 'reveal')).toBe(true);
    expect(t.state.scores).toEqual([0, v * 2, 0]);
    expect(t.state.idx).toBe(1);
  });

  it('shares ties, rejects bad years and repeat guesses', () => {
    let s = createState(2, {}, r());
    const y = eventOf(s).y;
    expect(() => applyMove(s, 0, { kind: 'guess', year: 1900 })).toThrow();
    s = applyMove(s, 0, { kind: 'guess', year: y - 2 }).state;
    expect(() => applyMove(s, 0, { kind: 'guess', year: y })).toThrow();
    s = applyMove(s, 1, { kind: 'guess', year: y + 2 }).state;
    expect(s.scores[0]).toBe(s.scores[1]);
    expect(s.scores[0]).toBeGreaterThan(0);
  });

  it('times out with only the guesses made, and doubles the last event', () => {
    let s: TimeCapsuleState = { ...createState(2, { events: 8 }, r()), idx: 7 };
    const ev = eventOf(s);
    s = applyMove(s, 0, { kind: 'guess', year: ev.y - 10 }).state;
    const t = onTimeout(s).state;
    expect(t.scores).toEqual([ev.v * 2, 0]);
    expect(t.result).toEqual({ kind: 'won', winners: [0] });
  });

  it('goes to sudden death on a tie and plays to a winner', () => {
    let s: TimeCapsuleState = { ...createState(3, { events: 8 }, r()), idx: 7, scores: [400, 400, 0] };
    const t = onTimeout(s);
    expect(t.events.some((e) => e.kind === 'sudden')).toBe(true);
    s = t.state;
    expect(s.inPlay).toEqual([0, 1]);
    const y = eventOf(s).y;
    s = applyMove(s, 0, { kind: 'guess', year: y }).state;
    s = applyMove(s, 1, { kind: 'guess', year: y === 2025 ? 2020 : y + 1 }).state;
    expect(s.result).toEqual({ kind: 'won', winners: [0] });
    for (const level of ['simple', 'challenging'] as const) {
      const rng = seededRng(3);
      let g = timeCapsuleRules.setup(4, { events: 12 }, rng);
      for (let n = 0; n < 2000 && g.result.kind === 'playing'; n++) {
        const seat = timeCapsuleRules.currentSeat(g)!;
        g = timeCapsuleRules.applyMove(g, seat, timeCapsuleRules.chooseMove(g, seat, level, rng), rng).state;
      }
      expect(g.result.kind).toBe('won');
    }
  });
});

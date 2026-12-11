import { describe, expect, it } from 'vitest';
import { applyMove, canMove, cardOf, createState, factFibRules, onTimeout, redactFactFib, type FactFibState } from '../src/games/factfib/rules';
import { CARDS } from '../src/games/factfib/cards';
import { seededRng } from '../src/engine/rng';

const r = () => seededRng(7);
const truth = (s: FactFibState) => cardOf(s).t;

describe('Fact or Fib', () => {
  it('a match deals distinct cards with a mix of facts and fibs', () => {
    const s = createState(3, { cards: 20 }, r());
    expect(new Set(s.deck).size).toBe(CARDS.length);
    const fibs = s.deck.slice(0, 20).filter((i) => !CARDS[i]!.t).length;
    expect(fibs).toBeGreaterThanOrEqual(8);
    expect(fibs).toBeLessThanOrEqual(12);
    expect(CARDS.some((c) => c.s.includes('Obama'))).toBe(false);
  });

  it('everyone calls at once; calls are secret until the reveal; scoring and the fastest bonus', () => {
    let s = createState(3, {}, r());
    const card = cardOf(s);
    expect([0, 1, 2].every((i) => canMove(s, i))).toBe(true);
    let t = applyMove(s, 2, { kind: 'call', fact: card.t });
    expect(t.events).toEqual([{ kind: 'locked', seat: 2 }]);
    s = t.state;
    expect(canMove(s, 2)).toBe(false);
    expect(() => applyMove(s, 2, { kind: 'call', fact: true })).toThrow();
    expect(redactFactFib(s, 0, false).picks).toEqual([null, null, null]);
    expect(redactFactFib(s, 2, false).picks[2]).toBe(card.t);
    s = applyMove(s, 0, { kind: 'call', fact: !card.t }).state;
    t = applyMove(s, 1, { kind: 'call', fact: card.t });
    expect(t.events[1]).toMatchObject({ kind: 'reveal', fact: card.t, fastest: 2 });
    expect(t.state.scores).toEqual([-card.v / 2, card.v, card.v * 1.5]);
    expect(t.state.idx).toBe(1);
    expect(t.state.picks).toEqual([null, null, null]);
  });

  it('time running out reveals; no call scores nothing', () => {
    let s = createState(2, {}, r());
    s = applyMove(s, 0, { kind: 'call', fact: truth(s) }).state;
    const v = cardOf(s).v;
    const t = onTimeout(s);
    expect(t.state.scores).toEqual([v * 1.5, 0]);
    expect(t.state.last?.picks).toEqual([truth(s), null]);
  });

  it('a tie after the last card goes to sudden death for the leaders only', () => {
    let s: FactFibState = { ...createState(3, { cards: 10 }, r()), idx: 9, scores: [500, 500, 100] };
    const right = truth(s);
    s = applyMove(s, 0, { kind: 'call', fact: right }).state;
    s = applyMove(s, 1, { kind: 'call', fact: right }).state;
    const t = applyMove(s, 2, { kind: 'call', fact: !right });
    // Seat 0 was fastest, so it pulls ahead and wins outright.
    expect(t.state.result).toEqual({ kind: 'won', winners: [0] });
    // Without a fastest bonus gap: both tied leaders time out.
    let u: FactFibState = { ...createState(3, { cards: 10 }, r()), idx: 9, scores: [500, 500, 100] };
    u = onTimeout(u).state;
    expect(u.inPlay).toEqual([0, 1]);
    expect(u.idx).toBe(10);
    expect(canMove(u, 2)).toBe(false);
    const sd = applyMove(applyMove(u, 1, { kind: 'call', fact: truth(u) }).state, 0, { kind: 'call', fact: !truth(u) });
    expect(sd.state.result).toEqual({ kind: 'won', winners: [1] });
  });

  it('computer games finish', () => {
    for (const level of ['simple', 'challenging'] as const) {
      const rng = seededRng(11);
      let s = factFibRules.setup(4, { cards: 20 }, rng);
      for (let i = 0; i < 400 && s.result.kind === 'playing'; i++) {
        const seat = factFibRules.currentSeat(s)!;
        s = factFibRules.applyMove(s, seat, factFibRules.chooseMove(s, seat, level, rng), rng).state;
      }
      expect(s.result.kind).toBe('won');
    }
  });
});

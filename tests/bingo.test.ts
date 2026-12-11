import { describe, expect, it } from 'vitest';
import { applyMove, bingoRules, createState, FREE, makeCard, needs, onTimeout, winningSquares, type BingoState } from '../src/games/bingo/rules';
import { seededRng } from '../src/engine/rng';

const r = () => seededRng(5);

describe('Bingo', () => {
  it('cards follow B-I-N-G-O ranges with a free centre and no repeats', () => {
    for (let k = 0; k < 20; k++) {
      const card = makeCard(seededRng(k));
      expect(card[12]).toBe(FREE);
      card.forEach((n, i) => {
        if (i === 12) return;
        const c = i % 5;
        expect(n).toBeGreaterThanOrEqual(c * 15 + 1);
        expect(n).toBeLessThanOrEqual(c * 15 + 15);
      });
      expect(new Set(card).size).toBe(25);
    }
  });

  it('calls rotate, balls never repeat, and a completed line wins', () => {
    let s = createState(3, {}, r());
    s = applyMove(s, 0, { kind: 'call' }, r()).state;
    expect(s.turn).toBe(1);
    expect(() => applyMove(s, 0, { kind: 'call' }, r())).toThrow();
    // Middle row has the free square. With 74 balls out, the last one left completes it.
    const card = s.cards[2]!;
    const row = [10, 11, 13, 14].map((i) => card[i]!);
    const rigged: BingoState = { ...s, called: [...row.slice(0, 3)], turn: 0 };
    expect(needs(card, rigged.called, 'line')).toBe(1);
    const left = Array.from({ length: 75 }, (_, i) => i + 1).filter((n) => n !== row[3]);
    const all = { ...rigged, called: left.filter((n) => !rigged.called.includes(n)).concat(rigged.called).slice(0, 74) };
    expect(all.called.length).toBe(74);
    const last = applyMove(all, 0, { kind: 'call' }, r());
    expect(last.events[0]).toMatchObject({ kind: 'call', ball: row[3] });
    expect(last.state.result.kind).toBe('won');
  });

  it('corners and full card patterns', () => {
    const card = makeCard(r());
    const corners = [0, 4, 20, 24].map((i) => card[i]!);
    expect(needs(card, corners, 'corners')).toBe(0);
    expect(winningSquares(card, corners, 'corners')).toEqual([0, 4, 20, 24]);
    expect(needs(card, corners, 'full')).toBe(20);
    expect(needs(card, [], 'line')).toBe(4);
  });

  it('timeout calls for you; computer games finish', () => {
    const s = createState(2, { pattern: 'full' }, r());
    expect(onTimeout(s, 0).state.called).toHaveLength(1);
    let g = s;
    for (let i = 0; i < 80 && g.result.kind === 'playing'; i++) g = bingoRules.applyMove(g, g.turn, bingoRules.chooseMove(g, g.turn, 'simple', r()), seededRng(i)).state;
    expect(g.result.kind).toBe('won');
  });
});

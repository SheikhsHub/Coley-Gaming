import { describe, expect, it } from 'vitest';
import { applyMove, bingoRules, canClaim, createState, FREE, makeCard, needs, onTimeout, winningSquares, type BingoState } from '../src/games/bingo/rules';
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

describe('Bingo, marking it yourself', () => {
  it('never wins automatically, punishes a false Bingo until the next ball, and pays a true one', () => {
    const rng = seededRng(2);
    let s = createState(2, { pattern: 'corners', daub: 'self' }, rng);
    expect(bingoRules.canMove!(s, 1)).toBe(true);
    const t = applyMove(s, 1, { kind: 'bingo' }, rng);
    expect(t.events[0]!.kind).toBe('false-bingo');
    s = t.state;
    expect(canClaim(s, 1)).toBe(false);
    expect(() => applyMove(s, 1, { kind: 'bingo' }, rng)).toThrow(/next ball/);
    s = applyMove(s, 0, { kind: 'call', at: 0 }, rng).state;
    expect(canClaim(s, 1)).toBe(true);
    expect(() => applyMove(s, 1, { kind: 'call', at: 0 }, rng)).toThrow();
    // Call balls until a card is done: nobody wins until they claim it.
    while (needs(s.cards[0]!, s.called, 'corners') > 0 && needs(s.cards[1]!, s.called, 'corners') > 0) s = applyMove(s, s.turn, { kind: 'call', at: s.called.length }, rng).state;
    expect(s.result.kind).toBe('playing');
    const done = needs(s.cards[0]!, s.called, 'corners') === 0 ? 0 : 1;
    const w = applyMove(s, done, { kind: 'bingo' }, rng).state;
    expect(w.result).toEqual({ kind: 'won', winners: [done] });
  });

  it('a computer claims its own Bingo when it is its turn', () => {
    const rng = seededRng(6);
    let s = bingoRules.setup(3, { pattern: 'line', daub: 'self' }, rng);
    let guard = 0;
    while (s.result.kind === 'playing' && guard++ < 400) {
      const seat = bingoRules.currentSeat(s)!;
      s = bingoRules.applyMove(s, seat, bingoRules.chooseMove(s, seat, 'simple', rng), rng).state;
    }
    expect(s.result.kind).toBe('won');
  });
});

describe('Bingo for a crowd', () => {
  it('deals a different card to each of 8 players and refuses 9', () => {
    const s = createState(8, {}, seededRng(4));
    expect(s.cards).toHaveLength(8);
    expect(new Set(s.cards.map((c) => JSON.stringify(c))).size).toBe(8);
    expect(() => createState(9, {}, seededRng(4))).toThrow(/2–8/);
  });
});

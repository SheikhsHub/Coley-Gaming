import { describe, expect, it } from 'vitest';
import { applyMove, chooseMove, createState, goFishRules, knownRanks, legalMoves, onTimeout, rankOf, redactGoFish, type GoFishState } from '../src/games/gofish/rules';
import { seededRng } from '../src/engine/rng';

const base = (patch: Partial<GoFishState>): GoFishState => ({ hands: [[], []], pond: [], books: [[], []], turn: 0, log: [], result: { kind: 'playing' }, ...patch });
const allCards = (s: GoFishState) => [...s.hands.flat(), ...s.pond, ...s.books.flat().flatMap((r) => ['S', 'H', 'D', 'C'].map((x) => r + x))];

describe('Go Fish', () => {
  it('deals 7 each to two players and 5 each to three or four', () => {
    const r = seededRng(1);
    for (const [n, each] of [[2, 7], [3, 5], [4, 5]] as const) {
      const s = createState(n, r);
      const books = s.books.flat().length;
      expect(s.hands.flat().length + books * 4).toBe(n * each);
      expect(new Set(allCards(s)).size).toBe(52);
    }
  });

  it('a hit hands over every card of the rank and you ask again', () => {
    const s = base({ hands: [['7S', '2H'], ['7H', '7D', '9C']], pond: ['3C', '4C'] });
    const t = applyMove(s, 0, { target: 1, rank: '7' });
    expect(t.state.hands[0]!.filter((c) => rankOf(c) === '7')).toHaveLength(3);
    expect(t.state.hands[1]).toEqual(['9C']);
    expect(t.state.turn).toBe(0);
    expect(t.state.log.at(-1)).toMatchObject({ got: 2 });
  });

  it('a miss is Go fish: draw one and the turn passes, unless you catch the rank', () => {
    const s = base({ hands: [['7S'], ['9C']], pond: ['3C', '7H'] });
    const miss = applyMove(s, 0, { target: 1, rank: '7' }).state;
    expect(miss.hands[0]).toContain('3C');
    expect(miss.turn).toBe(1);
    const lucky = applyMove({ ...s, pond: ['7H', '3C'] }, 0, { target: 1, rank: '7' });
    expect(lucky.state.turn).toBe(0);
    expect(lucky.events.some((e) => e.kind === 'lucky')).toBe(true);
    // No event ever names the drawn card.
    expect(JSON.stringify(lucky.events)).not.toContain('7H');
  });

  it('four of a rank becomes a book; you may only ask for ranks you hold, of someone with cards', () => {
    const s = base({ hands: [['7S', '7C', '7D', '2H'], ['7H', '9C']], pond: ['3C'] });
    const t = applyMove(s, 0, { target: 1, rank: '7' }).state;
    expect(t.books[0]).toEqual(['7']);
    expect(t.hands[0]).toEqual(['2H']);
    expect(() => applyMove(s, 0, { target: 1, rank: '9' })).toThrow();
    expect(() => applyMove(s, 0, { target: 0, rank: '7' })).toThrow();
  });

  it('timeout passes the turn', () => {
    const s = base({ hands: [['7S'], ['9C']], pond: ['3C'] });
    expect(onTimeout(s, 0).state.turn).toBe(1);
  });

  it('challenging asks for a rank someone is known to hold', () => {
    const s = base({ hands: [['9S', '2H', '3H'], ['9C', '5D']], log: [{ seat: 1, target: 0, rank: '9', got: 0, lucky: false }] });
    expect(knownRanks(s)[1]!.has('9')).toBe(true);
    expect(chooseMove(s, 0, 'challenging', seededRng(1))).toEqual({ target: 1, rank: '9' });
  });

  it('computer games always finish with all 13 books and no lost cards', () => {
    const r = seededRng(5);
    for (const n of [2, 3, 4]) {
      for (let g = 0; g < 20; g++) {
        let s = goFishRules.setup(n, {}, r);
        for (let i = 0; i < 2000 && s.result.kind === 'playing'; i++) {
          expect(legalMoves(s).length).toBeGreaterThan(0);
          s = applyMove(s, s.turn, chooseMove(s, s.turn, i % 2 ? 'simple' : 'challenging', r)).state;
        }
        expect(s.result.kind).toBe('won');
        expect(s.books.flat()).toHaveLength(13);
        expect(new Set(allCards(s)).size).toBe(52);
      }
    }
  });

  it('redaction shows a seat only its own hand', () => {
    const s = createState(3, seededRng(2));
    const v = redactGoFish(s, 1, '??');
    expect(v.hands[1]).toEqual(s.hands[1]);
    expect(v.hands[0]!.every((c) => c === '??')).toBe(true);
    expect(v.pond.every((c) => c === '??')).toBe(true);
    expect(redactGoFish(s, null, '??').hands.flat().every((c) => c === '??')).toBe(true);
  });
});

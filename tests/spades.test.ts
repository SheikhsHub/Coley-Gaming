import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import {
  DEFAULT_SETTINGS,
  allowedBids,
  applyMove,
  chooseMove,
  countBooks,
  createState,
  gameResult,
  legalCards,
  lowestFirst,
  makeDeck,
  onTimeout,
  planCard,
  power,
  renegePenalty,
  scoreHand,
  sortHand,
  trickWinner,
  type Bid,
  type SpadesState,
} from '../src/games/spades/rules';

const bid = (n: number, nil = false, blind = false): Bid => ({ n, nil, blind });

describe('spades deck and card order', () => {
  it('has 52 cards: two Jokers in, 2♣ and 2♥ out by default', () => {
    const d = makeDeck('CH');
    expect(d).toHaveLength(52);
    expect(new Set(d).size).toBe(52);
    expect(d).toContain('BJ');
    expect(d).toContain('LJ');
    expect(d).not.toContain('2C');
    expect(d).not.toContain('2H');
    expect(d).toContain('2D');
    expect(makeDeck('HD')).toContain('2C');
  });
  it('ranks Big Joker > Little Joker > 2♠ > A♠ > K♠ … 3♠', () => {
    const order = ['BJ', 'LJ', '2S', 'AS', 'KS', 'QS', 'JS', '10S', '3S'];
    for (let i = 1; i < order.length; i++) expect(power(order[i - 1]!)).toBeGreaterThan(power(order[i]!));
  });
  it('any trump beats any other suit; otherwise the highest card of the led suit wins', () => {
    expect(trickWinner([{ seat: 0, card: 'AH' }, { seat: 1, card: '3S' }, { seat: 2, card: 'KH' }, { seat: 3, card: '2D' }]).seat).toBe(1);
    expect(trickWinner([{ seat: 0, card: '5H' }, { seat: 1, card: 'AD' }, { seat: 2, card: 'KH' }, { seat: 3, card: '9H' }]).seat).toBe(2);
    expect(trickWinner([{ seat: 0, card: 'AS' }, { seat: 1, card: '2S' }, { seat: 2, card: 'LJ' }, { seat: 3, card: 'BJ' }]).seat).toBe(3);
    expect(trickWinner([{ seat: 0, card: '4C' }, { seat: 1, card: 'LJ' }, { seat: 2, card: 'KS' }, { seat: 3, card: 'AC' }]).seat).toBe(1);
  });
  it('deals 13 cards each with no card twice', () => {
    const s = createState({}, 42);
    expect(s.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(s.hands.flat()).size).toBe(52);
  });
});

describe('spades bidding', () => {
  it('requires each team to bid at least four (the board)', () => {
    let s = createState({}, 1, 3); // seat 0 bids first
    expect(allowedBids(s, 0).numbers[0]).toBe(1);
    s = applyMove(s, 0, { kind: 'bid', n: 1 }).state;
    s = applyMove(s, 1, { kind: 'bid', n: 0 }).state; // nil
    expect(allowedBids(s, 2).numbers[0]).toBe(3);
    expect(allowedBids(s, 2).nil).toBe(false);
    expect(allowedBids(s, 3).numbers[0]).toBe(4);
    expect(allowedBids(s, 3).nil).toBe(false);
    expect(() => applyMove(s, 2, { kind: 'bid', n: 2 })).toThrow();
  });
  it('leaves only nil when a partner bids 13, for the computer and for a timeout', () => {
    let s = createState({}, 1, 3);
    s = applyMove(s, 0, { kind: 'bid', n: 13 }).state;
    s = applyMove(s, 1, { kind: 'bid', n: 3 }).state;
    expect(allowedBids(s, 2).numbers).toEqual([]);
    expect(allowedBids(s, 2).nil).toBe(true);
    for (const level of ['simple', 'challenging'] as const) expect(chooseMove(s, 2, level, seededRng(1))).toEqual({ kind: 'bid', n: 0 });
    expect(onTimeout(s).state.bids[2]).toMatchObject({ nil: true });
  });
  it('allows nil beside a partner who bid four or more', () => {
    let s = createState({}, 1, 3);
    s = applyMove(s, 0, { kind: 'bid', n: 5 }).state;
    s = applyMove(s, 1, { kind: 'bid', n: 3 }).state;
    expect(allowedBids(s, 2).nil).toBe(true);
    s = applyMove(s, 2, { kind: 'bid', n: 0, blind: true }).state;
    expect(s.bids[2]).toEqual(bid(0, true, true));
  });
  it('caps a team at 13 books', () => {
    let s = createState({}, 1, 3);
    s = applyMove(s, 0, { kind: 'bid', n: 10 }).state;
    s = applyMove(s, 1, { kind: 'bid', n: 2 }).state;
    expect(allowedBids(s, 2).numbers.at(-1)).toBe(3);
  });
  it('counts sure books with reasons', () => {
    const a = countBooks(['BJ', 'LJ', '2S', 'AS', 'AH', '3H', '4H', '5C', '6C', '7C', '8D', '9D', '10D']);
    expect(a.estimate).toBeGreaterThanOrEqual(5);
    expect(a.lines.join(' ')).toMatch(/Big Joker/);
  });
});

function toPlay(seed = 7): SpadesState {
  let s = createState({}, seed, 3);
  for (let i = 0; i < 4; i++) s = applyMove(s, s.turn, chooseMove(s, s.turn, 'simple', seededRng(i))).state;
  return s;
}

describe('spades play', () => {
  it('cannot lead spades until broken unless holding only spades', () => {
    const s = { ...toPlay(), hands: [['AS', '3H'], [], [], []], turn: 0, trick: [] } as SpadesState;
    expect(legalCards(s, 0)).toEqual(['3H']);
    expect(legalCards({ ...s, hands: [['AS', 'BJ'], [], [], []] }, 0)).toEqual(['AS', 'BJ']);
    expect(legalCards({ ...s, spadesBroken: true }, 0)).toEqual(['AS', '3H']);
  });
  it('must follow suit; Jokers follow spades; void may cut', () => {
    const base = { ...toPlay(), turn: 1, trick: [{ seat: 0, card: '5S' }] } as SpadesState;
    expect(legalCards({ ...base, hands: [[], ['BJ', '4H'], [], []] }, 1)).toEqual(['BJ']);
    const hearts = { ...base, trick: [{ seat: 0, card: '5H' }] };
    expect(legalCards({ ...hearts, hands: [[], ['BJ', '4H'], [], []] }, 1)).toEqual(['4H']);
    expect(legalCards({ ...hearts, hands: [[], ['BJ', '4C'], [], []] }, 1).sort()).toEqual(['4C', 'BJ']);
  });
  it('cutting breaks spades and the trick winner leads next', () => {
    let s = toPlay(3);
    let broke = false;
    let guard = 0;
    while (!broke && guard++ < 52) {
      const seat = s.turn;
      const t = applyMove(s, seat, { kind: 'play', card: lowestFirst(legalCards(s, seat)).reverse()[0]! });
      broke = t.events.some((e) => e.kind === 'broken');
      s = t.state;
      if (t.events.some((e) => e.kind === 'trick')) expect(s.turn).toBe(s.lastTrick!.winner);
    }
    expect(s.spadesBroken).toBe(true);
  });
  it('timeout plays the lowest legal card, or the lowest allowed bid', () => {
    let s = createState({}, 5, 3);
    s = onTimeout(s).state;
    expect(s.bids[0]).toEqual(bid(1));
    s = toPlay(5);
    const lead = s.turn;
    const expected = lowestFirst(legalCards(s, lead))[0];
    s = onTimeout(s).state;
    expect(s.trick[0]).toEqual({ seat: lead, card: expected });
  });
});

describe('spades scoring', () => {
  const S = DEFAULT_SETTINGS;
  it('made bid: 10 per book bid plus one per bag', () => {
    const r = scoreHand([bid(3), bid(2), bid(2), bid(4)], [4, 3, 2, 4], [0, 0], [0, 0], S);
    expect(r.points).toEqual([51, 61]);
    expect(r.bagsAdded).toEqual([1, 1]);
  });
  it('set: minus 10 per book bid', () => {
    const r = scoreHand([bid(5), bid(2), bid(3), bid(2)], [3, 4, 2, 4], [0, 0], [0, 0], S);
    expect(r.points[0]).toBe(-80);
    expect(r.points[1]).toBe(44);
  });
  it('nil ±100, blind nil ±200; a broken nil’s books are bags', () => {
    const r = scoreHand([bid(0, true), bid(0, true, true), bid(5), bid(4)], [0, 2, 6, 5], [0, 0], [0, 0], S);
    expect(r.points[0]).toBe(100 + 51);
    expect(r.points[1]).toBe(-200 + 41);
    expect(r.bagsAdded).toEqual([1, 3]);
  });
  it('every ten bags costs 100 and the count rolls over', () => {
    const r = scoreHand([bid(3), bid(4), bid(3), bid(3)], [5, 3, 2, 3], [8, 0], [100, 0], S);
    expect(r.points[0]).toBe(61);
    expect(r.bags[0]).toBe(9);
    const r2 = scoreHand([bid(3), bid(4), bid(3), bid(2)], [7, 3, 1, 2], [8, 0], [100, 0], S);
    expect(r2.points[0]).toBe(60 + 2 - 100);
    expect(r2.bags[0]).toBe(0);
    expect(r2.lines[0]!.join(' ')).toMatch(/Bags reached 10/);
  });
  it('bag penalty can be switched off', () => {
    const r = scoreHand([bid(1), bid(4), bid(3), bid(5)], [8, 4, 1, 0], [5, 0], [0, 0], { ...S, bagPenalty: 0 });
    expect(r.bags[0]).toBe(10);
    expect(r.points[0]).toBe(45);
  });
  it('renege moves three books to the other team', () => {
    expect(renegePenalty([7, 6], 0)).toEqual([4, 9]);
    expect(renegePenalty([2, 11], 0)).toEqual([0, 13]);
  });
  it('first to the target wins; -200 loses; ties play on', () => {
    expect(gameResult([510, 300], 500)).toEqual({ kind: 'won', winners: [0, 2] });
    expect(gameResult([100, -200], 500)).toEqual({ kind: 'won', winners: [0, 2] });
    expect(gameResult([-210, 50], 500)).toEqual({ kind: 'won', winners: [1, 3] });
    expect(gameResult([520, 520], 500)).toEqual({ kind: 'playing' });
    expect(gameResult([480, 499], 500)).toEqual({ kind: 'playing' });
  });
});

describe('spades full games', () => {
  it('plays complete games at both levels; books add to 13 every hand', () => {
    for (const level of ['simple', 'challenging'] as const) {
      const rng = seededRng(level.length);
      let s = createState({ target: 300 }, 11, 3);
      let guard = 0;
      while (s.result.kind === 'playing' && guard++ < 3000) s = applyMove(s, s.turn, chooseMove(s, s.turn, level, rng)).state;
      expect(s.result.kind).toBe('won');
      for (const h of s.history) expect(h.books.reduce((a, b) => a + b, 0)).toBe(13);
    }
  });
  it('Challenging partners beat Simple ones over several games', () => {
    let wins = 0;
    for (let g = 0; g < 6; g++) {
      const rng = seededRng(100 + g);
      let s = createState({ target: 300 }, 200 + g, g % 4);
      while (s.result.kind === 'playing') {
        const lvl = s.turn % 2 === 0 ? 'challenging' : 'simple';
        s = applyMove(s, s.turn, chooseMove(s, s.turn, lvl, rng)).state;
      }
      if (s.result.kind === 'won' && s.result.winners.includes(0)) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  });
  it('explains every planned card and plans only legal cards', () => {
    let s = toPlay(9);
    while (s.history.length === 0) {
      const plan = planCard(s, s.turn);
      expect(legalCards(s, s.turn)).toContain(plan.card);
      expect(plan.why.length).toBeGreaterThan(10);
      s = applyMove(s, s.turn, { kind: 'play', card: plan.card }).state;
    }
  });
  it('sorts a hand spades first, high to low', () => {
    expect(sortHand(['3H', 'BJ', '2S', 'AS', '4D'])).toEqual(['BJ', '2S', 'AS', '3H', '4D']);
  });
});

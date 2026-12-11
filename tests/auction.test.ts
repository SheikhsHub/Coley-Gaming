import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { CATEGORIES, QUESTIONS } from '../src/games/auction/questions';
import { applyMove, auctionRules, createState, isMystery, isRight, onTimeout, questionOf, redactAuction, type AuctionState } from '../src/games/auction/rules';

const r = () => seededRng(4);

describe('Auction House', () => {
  it('has clean questions', () => {
    expect(QUESTIONS.length).toBeGreaterThan(2000);
    expect(CATEGORIES.southpark).toBeUndefined();
    for (const q of QUESTIONS) {
      expect(CATEGORIES[q.cat]).toBeTruthy();
      expect(isRight(q.a, q)).toBe(true);
    }
    expect(QUESTIONS.some((q) => /Gyatt|Damn Daniel|Pregnant/.test(q.q + q.a))).toBe(false);
  });

  it('matches answers fairly', () => {
    const q = { a: 'iPod (Classic)', alt: ['iPod'] };
    expect(isRight('ipod', q)).toBe(true);
    expect(isRight('an ipod classic', q)).toBe(true);
    expect(isRight('classic', q)).toBe(false);
    expect(isRight('46', { a: '47' })).toBe(false);
    expect(isRight('the nokia 3310', { a: 'Nokia 3310' })).toBe(true);
  });

  it('keeps a pack and level to its questions, with varied categories', () => {
    const s = createState(2, { pack: 'nostalgia', level: 'hard', lots: 12 }, r());
    expect(s.deck).toHaveLength(12);
    expect(s.deck.every((i) => QUESTIONS[i]!.pack === 'nostalgia' && QUESTIONS[i]!.v >= 400)).toBe(true);
    expect(new Set(s.deck.map((i) => QUESTIONS[i]!.cat)).size).toBe(12);
    expect(isMystery({ idx: 3, total: 12 })).toBe(true);
    expect(isMystery({ idx: 11, total: 12 })).toBe(false);
  });

  it('bids round the table and sells to the last bidder standing', () => {
    let s = createState(3, { level: 'medium' }, r());
    expect(s.turn).toBe(0);
    s = applyMove(s, 0, { kind: 'raise' }).state;
    expect([s.bid, s.top, s.turn]).toEqual([200, 0, 1]);
    s = applyMove(s, 1, { kind: 'raise' }).state;
    expect([s.bid, s.top, s.turn]).toEqual([300, 1, 2]);
    s = applyMove(s, 2, { kind: 'pass' }).state;
    expect(s.turn).toBe(0);
    s = applyMove(s, 0, { kind: 'pass' }).state;
    expect([s.phase, s.top, s.bid]).toEqual(['answer', 1, 300]);
    const t = applyMove(s, 1, { kind: 'answer', text: questionOf(s).a });
    expect(t.state.scores).toEqual([0, 300, 0]);
    expect(t.state.hot).toBe(1);
    expect(t.state.turn).toBe(1);
  });

  it('sticks the hot seat with an unwanted lot and caps bids', () => {
    let s = createState(2, { level: 'medium' }, r());
    s = applyMove(s, 0, { kind: 'pass' }).state;
    s = applyMove(s, 1, { kind: 'pass' }).state;
    expect([s.phase, s.top, s.bid, s.forced]).toEqual(['answer', 0, 200, true]);
    // Score 0: the cap is 400, so after 200 and 300 a raise to 400 is fine, 500 is not.
    let b = createState(2, { level: 'medium' }, r());
    b = applyMove(b, 0, { kind: 'raise' }).state;
    b = applyMove(b, 1, { kind: 'raise' }).state;
    b = applyMove(b, 0, { kind: 'raise' }).state;
    expect(b.bid).toBe(400);
    expect(() => applyMove(b, 1, { kind: 'raise' })).toThrow(/more than you can bid/);
  });

  it('a miss costs the bid and opens a secret steal for half', () => {
    let s: AuctionState = createState(3, { level: 'challenging' }, r());
    s = applyMove(s, 0, { kind: 'raise' }).state;
    s = applyMove(s, 1, { kind: 'pass' }).state;
    s = applyMove(s, 2, { kind: 'pass' }).state;
    s = applyMove(s, 0, { kind: 'answer', text: 'zzz wrong' }).state;
    expect(s.phase).toBe('steal');
    s = applyMove(s, 2, { kind: 'steal', text: questionOf(s).a }).state;
    expect(redactAuction(s, 1, false).steals).toEqual([null, null, null]);
    const t = applyMove(s, 1, { kind: 'steal', text: 'qqq wrong' });
    expect(t.state.last!.thief).toBe(2);
    expect(t.state.scores).toEqual([-400, -200, 200]);
  });

  it('a timeout passes a bidder and misses for a buyer', () => {
    let s = createState(2, { level: 'medium' }, r());
    s = onTimeout(s).state;
    expect(s.passed).toEqual([0]);
    s = onTimeout(s).state;
    expect(s.phase).toBe('answer');
    s = onTimeout(s).state;
    expect([s.phase, s.answer]).toEqual(['steal', null]);
  });

  it('plays a whole game of computers to a winner', () => {
    const rng = seededRng(8);
    let s = auctionRules.setup(4, { lots: 12, pack: 'all', level: 'hard' }, rng);
    let guard = 0;
    while (s.result.kind === 'playing' && guard++ < 2000) {
      const seat = auctionRules.currentSeat(s)!;
      s = auctionRules.applyMove(s, seat, auctionRules.chooseMove(s, seat, 'challenging', rng), rng).state;
    }
    expect(s.result.kind).toBe('won');
  });
});

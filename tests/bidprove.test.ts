import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { LISTS } from '../src/games/bidprove/lists';
import { applyMove, bidProveRules, createState, listOf, matchAnswer, onTimeout, redactBidProve, type BidProveState } from '../src/games/bidprove/rules';

const r = () => seededRng(11);
const list = (topic: string) => LISTS.find((l) => l.topic.startsWith(topic))!;
const withList = (s: BidProveState, topic: string): BidProveState => ({ ...s, deck: s.deck.map((d, i) => (i === s.round ? LISTS.indexOf(list(topic)) : d)) });

describe('Bid & Prove', () => {
  it('matches answers forgivingly but never twice or wrongly', () => {
    const fp = list('Name characters on The Fresh Prince');
    expect(fp.answers[matchAnswer(fp, 'uncle phil', [])]).toBe('Uncle Phil');
    expect(fp.answers[matchAnswer(fp, 'phil', [])]).toBe('Uncle Phil');
    expect(fp.answers[matchAnswer(fp, "will's mom", [])]).toBe("Vy Smith (Will's mom)");
    expect(fp.answers[matchAnswer(fp, 'carlten', [])]).toBe('Carlton');
    expect(matchAnswer(fp, 'Carlton', [fp.answers.indexOf('Carlton')])).toBe(-1);
    expect(matchAnswer(fp, 'Urkel', [])).toBe(-1);
    const mcu = list('Name Marvel Cinematic Universe');
    expect(mcu.answers[matchAnswer(mcu, 'iron man 2', [])]).toBe('Iron Man 2');
    expect(mcu.answers[matchAnswer(mcu, 'iron man 3', [])]).toBe('Iron Man 3');
    for (const l of LISTS) for (const a of l.answers) expect(matchAnswer(l, a, [])).toBeGreaterThanOrEqual(0);
  });

  it('hides bids, gives the high bid the prove, and pays a proof', () => {
    let s = withList(createState(3, {}, r()), 'Name the Seven Dwarfs');
    s = applyMove(s, 0, { kind: 'bid', n: 3 }).state;
    expect(redactBidProve(s, 1, false).bids).toEqual([null, null, null]);
    s = applyMove(s, 1, { kind: 'bid', n: 5 }).state;
    s = applyMove(s, 2, { kind: 'bid', n: 5 }).state;
    expect(s.phase).toBe('prove');
    expect(s.holder).toBe(1);
    expect(() => applyMove(s, 0, { kind: 'name', text: 'Doc' })).toThrow();
    s = applyMove(s, 1, { kind: 'name', text: 'Doc' }).state;
    s = applyMove(s, 1, { kind: 'name', text: 'doc' }).state;
    expect(s.found).toHaveLength(1);
    expect(s.misses).toEqual(['doc']);
    for (const d of ['grumpy', 'Happy', 'sleepy', 'Dopey']) s = applyMove(s, 1, { kind: 'name', text: d }).state;
    expect(s.scores).toEqual([0, 500, 0]);
    expect(s.round).toBe(1);
    expect(s.phase).toBe('bid');
  });

  it('pays the others when the prover falls short, and ignores a late answer', () => {
    let s = withList(createState(3, {}, r()), 'Name the Seven Dwarfs');
    s = applyMove(s, 0, { kind: 'bid', n: 6 }).state;
    s = onTimeout(s).state;
    expect(s.holder).toBe(0);
    s = applyMove(s, 0, { kind: 'name', text: 'Doc', round: 0 }).state;
    s = onTimeout(s).state;
    expect(s.scores).toEqual([0, 150, 150]);
    expect(() => applyMove(s, 0, { kind: 'name', text: 'Doc', round: 0 })).toThrow();
  });

  it('computers finish games', () => {
    for (const level of ['simple', 'challenging'] as const) {
      const rng = seededRng(4);
      let g = bidProveRules.setup(4, { rounds: 8 }, rng);
      for (let n = 0; n < 3000 && g.result.kind === 'playing'; n++) {
        const seat = bidProveRules.currentSeat(g)!;
        g = bidProveRules.applyMove(g, seat, bidProveRules.chooseMove(g, seat, level, rng), rng).state;
      }
      expect(g.result.kind).toBe('won');
      expect(listOf(g)).toBeTruthy();
    }
  });
});

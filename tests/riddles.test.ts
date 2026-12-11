import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { RIDDLES } from '../src/games/riddles/riddles';
import { applyMove, atOf, createState, isRight, onTimeout, riddleOf, riddleRules, type RiddleState } from '../src/games/riddles/rules';

const r = () => seededRng(5);
const find = (a: string) => RIDDLES.find((x) => x.a === a)!;

describe('Riddle Me This', () => {
  it('has three lines and an answer for every riddle', () => {
    expect(RIDDLES.length).toBeGreaterThan(120);
    for (const x of RIDDLES) {
      expect(x.lines).toHaveLength(3);
      expect(x.a.length).toBeGreaterThan(0);
      expect([200, 400, 600]).toContain(x.v);
      expect(isRight(x, x.a)).toBe(true);
      for (const junk of ['yes', 'no', 'it', 'a', 'idk', 'nothing at all really']) if (x.a !== 'Nothing') expect(isRight(x, junk)).toBe(false);
    }
  });

  it('forgives articles, case, small typos and key phrases, but not lists or wrong answers', () => {
    expect(isRight(find('A map'), 'map')).toBe(true);
    expect(isRight(find('A map'), 'The Map!')).toBe(true);
    expect(isRight(find('A candle'), 'a candel')).toBe(true);
    expect(isRight(find('He had hiccups; the scare cured them'), 'he had the hiccups')).toBe(true);
    expect(isRight(find('SpongeBob SquarePants'), 'sponge bob')).toBe(true);
    expect(isRight(find('A map'), 'globe')).toBe(false);
    expect(isRight(find('Ton'), 'tin')).toBe(false);
    expect(isRight(find('A towel'), 'map clock candle towel sponge glove stamp river')).toBe(false);
  });

  it('pays double on line 1, docks a wrong answer and sits that player out', () => {
    let s = createState(3, { riddles: 8, level: '200' }, r());
    const v = riddleOf(s).v;
    s = applyMove(s, 1, { kind: 'answer', text: 'zzzz nope' }).state;
    expect(s.scores[1]).toBe(-v / 2);
    expect(() => applyMove(s, 1, { kind: 'pass' })).toThrow();
    const t = applyMove(s, 2, { kind: 'answer', text: riddleOf(s).a });
    expect(t.state.scores[2]).toBe(v * 2);
    expect(t.state.idx).toBe(1);
    expect(t.events.some((e) => e.kind === 'solved')).toBe(true);
  });

  it('shows the next line when everyone passes, and nobody scores after line 3', () => {
    let s = createState(2, { level: '400' }, r());
    s = applyMove(s, 0, { kind: 'pass' }).state;
    expect(s.line).toBe(0);
    s = applyMove(s, 1, { kind: 'pass' }).state;
    expect(s.line).toBe(1);
    s = onTimeout(s).state;
    expect(s.line).toBe(2);
    const v = riddleOf(s).v;
    const t = applyMove(s, 0, { kind: 'answer', text: riddleOf(s).a }).state;
    expect(t.scores[0]).toBe(v);
    const u = onTimeout(s).state;
    expect(u.idx).toBe(1);
    expect(u.scores).toEqual([0, 0]);
  });

  it('rejects a late tap meant for an earlier riddle or line', () => {
    let s = createState(2, {}, r());
    const old = atOf(s);
    s = applyMove(s, 0, { kind: 'answer', text: riddleOf(s).a, at: old }).state;
    expect(() => applyMove(s, 1, { kind: 'answer', text: 'map', at: old })).toThrow(/Too late/);
    const line0 = atOf(s);
    s = onTimeout(s).state;
    expect(() => applyMove(s, 1, { kind: 'pass', at: line0 })).toThrow(/Too late/);
    expect(applyMove(s, 1, { kind: 'answer', text: 'zz', at: line0 }).state.out).toEqual([1]);
  });

  it('doubles the Sphinx riddle, goes to sudden death on a tie, and computers finish games', () => {
    let s: RiddleState = { ...createState(3, { riddles: 8 }, r()), idx: 7, scores: [400, 400, 0] };
    const v = riddleOf(s).v;
    const t = applyMove(s, 2, { kind: 'answer', text: riddleOf(s).a }).state;
    expect(t.scores[2]).toBe(v * 4);
    s = onTimeout(onTimeout(onTimeout(s).state).state).state;
    expect(s.inPlay).toEqual([0, 1]);
    for (const level of ['simple', 'challenging'] as const) {
      const rng = seededRng(9);
      let g = riddleRules.setup(4, { riddles: 12 }, rng);
      for (let n = 0; n < 5000 && g.result.kind === 'playing'; n++) {
        const seat = riddleRules.currentSeat(g)!;
        g = riddleRules.applyMove(g, seat, riddleRules.chooseMove(g, seat, level, rng), rng).state;
      }
      expect(g.result.kind).toBe('won');
    }
  });
});

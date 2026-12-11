import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { PROMPTS } from '../src/games/bluff/prompts';
import { HOUSE, TRUTH, applyMove, atOf, bluffRules, createState, isTruth, onTimeout, ownChoice, promptOf, redactBluff, valueOf, type BluffState } from '../src/games/bluff/rules';

const r = () => seededRng(11);
const truthIdx = (s: BluffState) => s.owners.findIndex((o) => o.includes(TRUTH));
const houseIdx = (s: BluffState) => s.owners.findIndex((o) => o.includes(HOUSE));

describe('Bluff Master', () => {
  it('has clean prompts', () => {
    expect(PROMPTS.length).toBeGreaterThan(120);
    for (const p of PROMPTS) {
      expect(p.q.split('___')).toHaveLength(2);
      expect([200, 400, 600]).toContain(p.v);
      expect(p.fakes).toHaveLength(2);
      for (const f of p.fakes) expect(isTruth(f, p.a)).toBe(false);
      expect(isTruth(p.a, p.a)).toBe(true);
    }
    expect(PROMPTS.some((p) => /butt|urine|politician|whiskey/i.test(p.q + p.a))).toBe(false);
  });

  it('keeps a difficulty to its facts', () => {
    const s = createState(2, { level: 'easier', rounds: 8 }, r());
    expect(s.deck).toHaveLength(8);
    expect(s.deck.every((i) => PROMPTS[i]!.v <= 400)).toBe(true);
  });

  it('scores the truth, fools and house fakes, and hides fakes and votes until the reveal', () => {
    let s = createState(3, { rounds: 5 }, r());
    const v = valueOf(s);
    s = applyMove(s, 0, { kind: 'fake', text: 'a purple walrus' }, r()).state;
    s = applyMove(s, 1, { kind: 'fake', text: 'seventeen spoons' }, r()).state;
    expect(redactBluff(s, 1, false).fakes).toEqual([null, 'seventeen spoons', null]);
    s = applyMove(s, 2, { kind: 'fake', text: 'my uncle' }, r()).state;
    expect(s.phase).toBe('vote');
    expect(s.choices).toContain(promptOf(s).a);
    const view = redactBluff(s, 0, false);
    expect(view.owners.flat()).toEqual([0]);
    const mine = (seat: number) => ownChoice(s, seat);
    expect(() => applyMove(s, 0, { kind: 'vote', pick: mine(0) }, r())).toThrow();
    // Seat 0 picks the truth, seat 1 falls for seat 0's fake, seat 2 falls for a house fake.
    s = applyMove(s, 0, { kind: 'vote', pick: truthIdx(s) }, r()).state;
    s = applyMove(s, 1, { kind: 'vote', pick: mine(0) }, r()).state;
    expect(redactBluff(s, 2, false).votes).toEqual([null, null, null]);
    const t = applyMove(s, 2, { kind: 'vote', pick: houseIdx(s) }, r());
    expect(t.state.last!.gains).toEqual([v + v / 2, 0, -v / 2]);
    expect(t.state.idx).toBe(1);
    expect(t.state.phase).toBe('write');
    expect(t.events.some((e) => e.kind === 'reveal')).toBe(true);
  });

  it('pays a player who writes the truth and sits them out of the vote', () => {
    let s = createState(2, { rounds: 5 }, r());
    const v = valueOf(s);
    s = applyMove(s, 0, { kind: 'fake', text: promptOf(s).a.toUpperCase() }, r()).state;
    s = applyMove(s, 1, { kind: 'fake', text: 'a purple walrus' }, r()).state;
    expect(s.knew).toEqual([true, false]);
    expect(s.choices.filter((c) => c === promptOf(s).a)).toHaveLength(1);
    expect(bluffRules.canMove!(s, 0)).toBe(false);
    s = applyMove(s, 1, { kind: 'vote', pick: truthIdx(s) }, r()).state;
    expect(s.last!.gains).toEqual([v, v]);
  });

  it('refuses a late move and moves on when time runs out', () => {
    let s = createState(2, { rounds: 5 }, r());
    const old = atOf(s);
    s = onTimeout(s).state;
    expect(s.phase).toBe('vote');
    expect(() => applyMove(s, 0, { kind: 'fake', text: 'late', at: old }, r())).toThrow(/Too late/);
    s = onTimeout(s).state;
    expect(s.idx).toBe(1);
    expect(s.last!.gains).toEqual([0, 0]);
  });

  it('plays a whole game of computers to a winner', () => {
    const rng = seededRng(3);
    let s = bluffRules.setup(4, { rounds: 8 }, rng);
    let guard = 0;
    while (s.result.kind === 'playing' && guard++ < 500) {
      const seat = bluffRules.currentSeat(s)!;
      s = bluffRules.applyMove(s, seat, bluffRules.chooseMove(s, seat, 'challenging', rng), rng).state;
    }
    expect(s.result.kind).toBe('won');
  });
});

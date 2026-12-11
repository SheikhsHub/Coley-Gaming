import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { PUZZLES, applyMove, choicesOf, createState, isRight, onTimeout, puzzleOf, thinkRules, valueOf, type ThinkState } from '../src/games/thinktwice/rules';

const r = () => seededRng(7);
const byAnswer = (a: string) => PUZZLES.find((p) => p.answer === a)!;

describe('Think Twice', () => {
  it('has 300 puzzles, each answerable with its own answer', () => {
    expect(PUZZLES).toHaveLength(300);
    for (const p of PUZZLES) {
      expect([1, 2, 3]).toContain(p.difficulty);
      expect(p.instructions.length).toBeGreaterThan(5);
      if (p.art) expect(p.art.startsWith('<svg')).toBe(true);
      expect(p.art).not.toMatch(/<script|on\w+=|href=/i);
      expect(isRight(p, p.answer)).toBe(true);
      const c = choicesOf(p);
      if (c) expect(c.filter((x) => isRight(p, x.value)).map((x) => x.value), p.id).toHaveLength(1);
      for (const junk of ['idk', 'nothing at all really', 'yes or no']) expect(isRight(p, junk)).toBe(false);
    }
  });

  it('accepts digits or words, articles and key phrases, but not hedged guesses', () => {
    const three = PUZZLES.find((p) => p.answer === '3')!;
    expect(isRight(three, '3')).toBe(true);
    expect(isRight(three, 'three')).toBe(true);
    expect(isRight(three, '4')).toBe(false);
    expect(isRight(byAnswer('75 cents'), '75')).toBe(true);
    expect(isRight(byAnswer('$9'), '9 dollars')).toBe(false);
    expect(isRight(byAnswer('$9'), '$9')).toBe(true);
    // Tap puzzles need the exact choice: "Up-left" is not "left".
    const left = PUZZLES.find((p) => p.answer === 'left')!;
    expect(choicesOf(left)).not.toBeNull();
    expect(isRight(left, 'Left')).toBe(true);
    expect(isRight(left, 'Up-left')).toBe(false);
    expect(choicesOf(PUZZLES.find((p) => p.answer === 'Yes')!)!.map((c) => c.label)).toEqual(['Yes', 'No']);
    expect(choicesOf(byAnswer('THINK OUTSIDE THE BOX'))).toBeNull();
    expect(isRight(byAnswer('THINK OUTSIDE THE BOX'), 'think outside the box')).toBe(true);
    expect(isRight(byAnswer('THINK OUTSIDE THE BOX'), 'think outsde the box')).toBe(true);
  });

  it('builds a deck that gets harder, with no near-twin questions, and keeps sudden death for ties', () => {
    const s = createState(2, { puzzles: 12 }, r());
    const main = s.deck.slice(0, 12).map((i) => PUZZLES[i]!);
    expect(main.map((p) => p.difficulty)).toEqual([...main.map((p) => p.difficulty)].sort());
    expect(main.every((p) => !p.sudden)).toBe(true);
    expect(PUZZLES[s.deck[12]!]!.sudden).toBe(true);
  });

  it('scores the first right answer and docks a wrong one', () => {
    let s = createState(3, {}, r());
    const v = valueOf(s);
    s = applyMove(s, 1, { kind: 'answer', text: 'zzzz nope' }).state;
    expect(s.scores[1]).toBe(-v / 2);
    expect(() => applyMove(s, 1, { kind: 'pass' })).toThrow();
    const t = applyMove(s, 2, { kind: 'answer', text: puzzleOf(s).answer, at: 0 });
    expect(t.state.scores[2]).toBe(v);
    expect(t.state.idx).toBe(1);
    expect(() => applyMove(t.state, 0, { kind: 'answer', text: 'late', at: 0 })).toThrow(/Too late/);
  });

  it('moves on when everyone passes or time runs out, and doubles the last puzzle', () => {
    let s = createState(2, { puzzles: 8 }, r());
    s = applyMove(s, 0, { kind: 'pass' }).state;
    s = applyMove(s, 1, { kind: 'pass' }).state;
    expect(s.idx).toBe(1);
    s = onTimeout(s).state;
    expect(s.idx).toBe(2);
    while (s.idx < 7) s = onTimeout(s).state;
    const base = [0, 100, 200, 300][puzzleOf(s).difficulty]!;
    expect(valueOf(s)).toBe(base * 2);
  });

  it('goes to sudden death on a tie, then ends with one winner', () => {
    let s: ThinkState = createState(2, { puzzles: 8 }, r());
    while (s.idx < 8 && s.result.kind === 'playing') s = onTimeout(s).state;
    expect(s.result.kind).toBe('playing');
    expect(s.idx).toBe(8);
    s = applyMove(s, 1, { kind: 'answer', text: puzzleOf(s).answer }).state;
    expect(s.result).toEqual({ kind: 'won', winners: [1] });
  });

  it('plays to the end with computers', () => {
    const rng = seededRng(3);
    let s = thinkRules.setup(4, { puzzles: 12 }, rng);
    for (let n = 0; n < 500 && thinkRules.status(s).kind === 'playing'; n++) {
      const seat = thinkRules.currentSeat(s)!;
      s = thinkRules.applyMove(s, seat, thinkRules.chooseMove(s, seat, 'challenging', rng), rng).state;
    }
    expect(thinkRules.status(s).kind).toBe('won');
  });
  it('names fruit tiles by number, never by the letters being solved', () => {
    const split = PUZZLES.filter((p) => p.mechanic.startsWith('split word'));
    expect(split).toHaveLength(5);
    for (const p of split) {
      const c = choicesOf(p)!;
      expect(c.map((x) => x.label)).toEqual(['Tile 1', 'Tile 2', 'Tile 3', 'Tile 4', 'Tile 5', 'Tile 6', 'Tile 7']);
      expect(c.filter((x) => isRight(p, x.value))).toHaveLength(1);
      const letters = [...p.art.matchAll(/>([A-Z]{1,4})<\/text>/g)].map((m) => m[1]!);
      expect(letters.length).toBeGreaterThan(0);
      for (const x of c) for (const word of x.label.split(' ')) expect(letters).not.toContain(word.toUpperCase());
      // The picture prints the same numbers under the tiles, 1 to 7 from the left.
      for (let n = 1; n <= 7; n++) expect(p.art).toContain(`>${n}</text>`);
      expect(p.reveal).toContain('>7</text>');
    }
  });
});

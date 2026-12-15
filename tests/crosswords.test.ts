import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { CROSS_PUZZLES } from '../src/games/crosswords/puzzles';
import { CROSS_PUZZLE_IDS, crossPuzzle } from '../src/games/options';
import { LETTER_POINTS, REVEALED, applyMove, atOf, canMove, cellsOf, chooseMove, createState, crossWordsRules, entriesOf, onTimeout, openCount, shownLetters, type CrossState } from '../src/games/crosswords/rules';

const r = () => seededRng(5);
const start = (players = 2, puzzle = 'old-time-sayings') => createState(players, { puzzle }, r());
const answerOf = (s: CrossState, e: number) => entriesOf(CROSS_PUZZLES[s.p]!)[e]!.answer;

describe('Crosswise puzzles', () => {
  it('matches every answer to its squares and uses every letter square', () => {
    for (const p of CROSS_PUZZLES) {
      const width = p.grid[0]!.length;
      expect(p.grid.every((row) => row.length === width), p.id).toBe(true);
      const used = new Set<string>();
      for (const e of entriesOf(p)) {
        cellsOf(e).forEach(([x, y], k) => {
          expect(p.grid[y]![x], `${p.id} ${e.answer}`).toBe(e.answer[k]);
          used.add(`${x},${y}`);
        });
        expect(e.clue.length, e.answer).toBeGreaterThan(10);
      }
      const letters = p.grid.flatMap((row, y) => Array.from(row).flatMap((c, x) => (c === '#' ? [] : [`${x},${y}`])));
      expect(used.size, p.id).toBe(letters.length);
    }
  });

  it('numbers clues from 1 by start square, and the lobby list matches the puzzles', () => {
    expect(CROSS_PUZZLES.map((p) => p.id)).toEqual([...CROSS_PUZZLE_IDS]);
    for (const p of CROSS_PUZZLES) {
      const ns = entriesOf(p).map((e) => e.n);
      expect(Math.min(...ns)).toBe(1);
      expect(new Set(entriesOf(p).map((e) => `${e.n}${e.dir}`)).size).toBe(p.entries.length);
    }
    expect(crossPuzzle('nappy-roots')).toBe('nappy-roots');
    expect(crossPuzzle('nope')).toBe('random');
  });

  it('keeps every board 11 by 11 or smaller with 12 to 16 clues and no stray words', () => {
    expect(CROSS_PUZZLES.length).toBeGreaterThanOrEqual(15);
    for (const p of CROSS_PUZZLES) {
      expect(p.entries.length, p.id).toBeGreaterThanOrEqual(12);
      expect(p.entries.length, p.id).toBeLessThanOrEqual(16);
      expect(p.grid[0]!.length, p.id).toBeLessThanOrEqual(11);
      expect(p.grid.length, p.id).toBeLessThanOrEqual(11);
      const starts = new Map(entriesOf(p).map((e) => [`${e.x},${e.y},${e.dir}`, e.answer]));
      const W = p.grid[0]!.length;
      const H = p.grid.length;
      const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? p.grid[y]![x]! : '#');
      for (const dir of ['a', 'd'] as const) {
        const [dx, dy] = dir === 'a' ? [1, 0] : [0, 1];
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            if (at(x, y) === '#' || at(x - dx, y - dy) !== '#') continue;
            let run = '';
            for (let k = 0; at(x + dx * k, y + dy * k) !== '#'; k++) run += at(x + dx * k, y + dy * k);
            if (run.length > 1) expect(starts.get(`${x},${y},${dir}`), `${p.id} stray ${run}`).toBe(run);
          }
      }
    }
  });

  it('keeps the clues family-safe', () => {
    const text = CROSS_PUZZLES.flatMap((p) => p.entries.map(([a, c]) => `${a} ${c}`)).join(' ').toLowerCase();
    for (const bad of ['vape', 'fuck', 'damn', 'sex', 'safe word', 'drank', 'bartender', 'rum ', 'crack', 'weed']) expect(text.includes(bad), bad).toBe(false);
  });
});

describe('Crosswise rules', () => {
  it('scores a right word, locks it in and restarts the clock', () => {
    const s = start();
    const at = atOf(s);
    const t = applyMove(s, 0, { kind: 'word', e: 0, text: answerOf(s, 0).toLowerCase(), at });
    expect(t.state.solved[0]).toBe(0);
    expect(t.state.scores[0]).toBe(answerOf(s, 0).length * LETTER_POINTS);
    expect(crossWordsRules.turnKey!(t.state)).not.toBe(crossWordsRules.turnKey!(s));
    expect(t.events.some((e) => e.kind === 'found')).toBe(true);
  });

  it('docks a wrong check and sits that player out until a word falls', () => {
    const s = start(3);
    const n = answerOf(s, 0).length;
    let t = applyMove(s, 1, { kind: 'word', e: 0, text: 'X'.repeat(n), at: atOf(s) }).state;
    expect(t.scores[1]).toBe((-n * LETTER_POINTS) / 2);
    expect(canMove(t, 1)).toBe(false);
    expect(() => applyMove(t, 1, { kind: 'pass' })).toThrow();
    t = applyMove(t, 2, { kind: 'word', e: 1, text: answerOf(t, 1), at: atOf(t) }).state;
    expect(canMove(t, 1)).toBe(true);
  });

  it('frees everyone once all have missed', () => {
    const s = start(2);
    const n = answerOf(s, 0).length;
    let t = applyMove(s, 0, { kind: 'word', e: 0, text: 'X'.repeat(n), at: atOf(s) }).state;
    t = applyMove(t, 1, { kind: 'word', e: 0, text: 'X'.repeat(n), at: atOf(t) }).state;
    expect(t.locked).toEqual([]);
  });

  it('refuses a stale check, a short answer and a solved word', () => {
    const s = start();
    expect(() => applyMove(s, 0, { kind: 'word', e: 0, text: 'AB', at: atOf(s) })).toThrow(/Fill all/);
    const t = applyMove(s, 0, { kind: 'word', e: 0, text: answerOf(s, 0), at: atOf(s) }).state;
    expect(() => applyMove(t, 1, { kind: 'word', e: 1, text: answerOf(t, 1), at: atOf(s) })).toThrow(/Too late/);
    expect(() => applyMove(t, 1, { kind: 'word', e: 0, text: answerOf(t, 0), at: atOf(t) })).toThrow(/still open/);
  });

  it('reveals a word for nobody when everyone passes or the clock runs out', () => {
    const s = start();
    let t = applyMove(s, 0, { kind: 'pass', at: atOf(s) }).state;
    expect(openCount(t)).toBe(s.solved.length);
    t = applyMove(t, 1, { kind: 'pass', at: atOf(t) }).state;
    expect(t.solved.filter((x) => x === REVEALED)).toHaveLength(1);
    const u = onTimeout(t).state;
    expect(u.solved.filter((x) => x === REVEALED)).toHaveLength(2);
    expect(u.scores).toEqual([0, 0]);
  });

  it('shows crossing letters and ends when every word is in', () => {
    let s = start(2, 'nappy-roots');
    for (let e = 0; e < s.solved.length; e++) s = applyMove(s, e % 2, { kind: 'word', e, text: answerOf(s, e), at: atOf(s) }).state;
    expect(shownLetters(s).size).toBeGreaterThan(50);
    expect(s.result.kind).toBe('won');
  });

  it('plays solo, and computers finish every puzzle', () => {
    expect(start(1).scores).toEqual([0]);
    const rng = seededRng(9);
    for (const id of CROSS_PUZZLE_IDS) {
      let s = createState(3, { puzzle: id }, rng);
      for (let k = 0; k < 2000 && s.result.kind === 'playing'; k++) {
        const seat = crossWordsRules.currentSeat(s)!;
        s = applyMove(s, seat, chooseMove(s, seat, 'challenging', rng)).state;
      }
      expect(s.result.kind, id).toBe('won');
    }
  });
});

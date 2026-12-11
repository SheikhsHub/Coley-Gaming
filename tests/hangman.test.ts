import { describe, expect, it } from 'vitest';
import { applyMove, candidates, chooseMove, createState, hangmanRules, onTimeout, pattern, redactHangman, type HangmanState } from '../src/games/hangman/rules';
import { ALL_WORDS } from '../src/games/hangman/words';
import { seededRng } from '../src/engine/rng';

const r = () => seededRng(3);
const base = (word: string, patch: Partial<HangmanState> = {}): HangmanState => ({
  players: 2, rounds: 3, round: 1, category: 'Animals', word, guessed: [], misses: 0, scores: [0, 0], turn: 0, used: [word], lastRound: null, result: { kind: 'playing' }, ...patch,
});

describe('Balloon Pop', () => {
  it('words are A–Z only and unique', () => {
    expect(ALL_WORDS.every((w) => /^[A-Z]+$/.test(w))).toBe(true);
    expect(new Set(ALL_WORDS).size).toBe(ALL_WORDS.length);
  });

  it('a hit scores per letter and goes again; a miss passes and pops a balloon', () => {
    let s = base('ZEBRA');
    s = applyMove(s, 0, { kind: 'letter', letter: 'e' }, r()).state;
    expect(s.scores).toEqual([1, 0]);
    expect(s.turn).toBe(0);
    s = applyMove(s, 0, { kind: 'letter', letter: 'Q' }, r()).state;
    expect(s.misses).toBe(1);
    expect(s.turn).toBe(1);
    expect(() => applyMove(s, 1, { kind: 'letter', letter: 'E' }, r())).toThrow();
    expect(pattern(s).join('')).toBe('_E___');
  });

  it('the last letter earns 3 bonus; solving earns 5 plus the hidden letters; a new word follows', () => {
    const last = applyMove(base('ZEBRA', { guessed: ['Z', 'E', 'B', 'R'] }), 0, { kind: 'letter', letter: 'A' }, r());
    expect(last.state.scores).toEqual([4, 0]);
    expect(last.state.round).toBe(2);
    expect(last.state.word).not.toBe('ZEBRA');
    expect(last.state.turn).toBe(1);
    const solved = applyMove(base('ZEBRA', { guessed: ['E'] }), 0, { kind: 'solve', word: 'zebra' }, r());
    expect(solved.state.scores).toEqual([9, 0]);
    expect(solved.state.lastRound).toMatchObject({ word: 'ZEBRA', solver: 0 });
  });

  it('a wrong solve is a miss; six misses lose the word; the last word ends the game', () => {
    const wrong = applyMove(base('ZEBRA'), 0, { kind: 'solve', word: 'HORSE' }, r());
    expect(wrong.state.misses).toBe(1);
    expect(wrong.events.some((e) => JSON.stringify(e).includes('HORSE'))).toBe(false);
    const lost = applyMove(base('ZEBRA', { misses: 5 }), 0, { kind: 'letter', letter: 'Q' }, r()).state;
    expect(lost.lastRound).toMatchObject({ solver: null });
    const end = applyMove(base('ZEBRA', { round: 3, scores: [2, 7], misses: 5 }), 0, { kind: 'letter', letter: 'Q' }, r()).state;
    expect(end.result).toEqual({ kind: 'won', winners: [1] });
  });

  it('timeout passes without a miss; redaction hides the word', () => {
    const s = base('ZEBRA', { guessed: ['A'] });
    expect(onTimeout(s, 0).state).toMatchObject({ turn: 1, misses: 0 });
    const red = redactHangman(s, false);
    expect(red.word).toBe('____A');
    expect(red.used).not.toContain('ZEBRA');
    expect(redactHangman(s, true).word).toBe('ZEBRA');
  });

  it('the challenging computer only reasons from what is visible, and finishes games', () => {
    const s = base('ZEBRA', { guessed: ['Z', 'E', 'B', 'R'] });
    expect(candidates(s)).toEqual(['ZEBRA']);
    expect(chooseMove(s, 0, 'challenging', r())).toEqual({ kind: 'solve', word: 'ZEBRA' });
    // Its candidate list is the same whether or not it can see the word.
    const hidden = redactHangman(base('GIRAFFE', { guessed: ['E'] }), false);
    expect(candidates(hidden)).toEqual(candidates(base('GIRAFFE', { guessed: ['E'] })));
    for (const level of ['simple', 'challenging'] as const) {
      const rng = seededRng(9);
      let g = createState(3, { rounds: 5 }, rng);
      for (let i = 0; i < 500 && g.result.kind === 'playing'; i++) g = hangmanRules.applyMove(g, g.turn, chooseMove(g, g.turn, level, rng), rng).state;
      expect(g.result.kind).toBe('won');
      expect(new Set(g.used).size).toBe(5);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import {
  DRAWER_POINTS,
  GUESS_POINTS,
  ROUND_MS,
  checkGuess,
  createGame,
  giveUp,
  guess,
  markCorrect,
  nextRound,
  skipWord,
  startDrawing,
  tick,
  winners,
} from '../src/games/sketch/rules';
import { CUSTOM_ID, MIX_ID, PACKS, parseCustomWords, wordsFor } from '../src/games/sketch/words';

const WORDS = Array.from({ length: 20 }, (_, i) => `word${i}`);
const game = (players = 3) => createGame(players, WORDS, seededRng(1));

describe('sketch word packs', () => {
  it('has five packs of at least 40 unique words each (brief §6.5, Jamaica pack removed 2026-12)', () => {
    expect(PACKS).toHaveLength(5);
    for (const p of PACKS) {
      expect(new Set(p.words.map((w) => w.toLowerCase())).size, p.label).toBe(p.words.length);
      expect(p.words.length, p.label).toBeGreaterThanOrEqual(40);
    }
  });
  it('keeps the brief’s own example words', () => {
    // 'the potato salad nobody trusts' became 'potato salad' after the 2026-12 playtest (undrawable qualifier).
    // Sketch leaves out the hard-to-draw ones (Ozempic, Electric Slide); Imposter still has them.
    const shared = PACKS.flatMap((p) => p.words);
    for (const w of ['Game Boy', 'potato salad', 'Ozempic', 'lace front', 'Electric Slide']) expect(shared).toContain(w);
    for (const w of ['Game Boy', 'lace front']) expect(wordsFor(MIX_ID)).toContain(w);
  });
  it('parses custom words from lines or commas, dropping blanks and repeats', () => {
    expect(parseCustomWords('cat, dog\n\n  cat \nAunt Pat')).toEqual(['cat', 'dog', 'Aunt Pat']);
    expect(wordsFor(CUSTOM_ID, ['a'])).toEqual(['a']);
  });
});

describe('sketch guessing', () => {
  it('matches ignoring case, spaces, punctuation and a leading article', () => {
    expect(checkGuess('  walkman!', 'Walkman')).toBe('yes');
    expect(checkGuess('game boy', 'Game Boy')).toBe('yes');
    expect(checkGuess('gameboy', 'Game Boy')).toBe('yes');
    expect(checkGuess('a pager', 'pager')).toBe('yes');
    expect(checkGuess('pagers', 'pager')).toBe('yes');
    expect(checkGuess('Pokemon cards', 'Pokémon cards')).toBe('yes');
  });
  it('accepts one typo in longer words and nudges near misses', () => {
    expect(checkGuess('tamagochi', 'Tamagotchi')).toBe('yes');
    expect(checkGuess('page', 'pager')).toBe('close');
    expect(checkGuess('paper', 'pager')).toBe('close');
    expect(checkGuess('dog', 'pager')).toBe('no');
    expect(checkGuess('', 'pager')).toBe('no');
  });
});

describe('sketch rounds', () => {
  it('rotates the drawer and gives each player two turns', () => {
    let s = game(3);
    expect(s.totalRounds).toBe(6);
    const drawers = [];
    while (s.phase !== 'over') {
      drawers.push(s.drawer);
      s = nextRound(giveUp(startDrawing(s, 0)));
    }
    expect(drawers).toEqual([0, 1, 2, 0, 1, 2]);
  });
  it('never repeats a word within a game', () => {
    let s = game(4);
    const seen = new Set<string>();
    while (s.phase !== 'over') {
      expect(seen.has(s.word)).toBe(false);
      seen.add(s.word);
      s = nextRound(giveUp(startDrawing(s, 0)));
    }
  });
  it('needs enough words for every round', () => {
    expect(() => createGame(4, ['a', 'b', 'c'], seededRng(1))).toThrow();
  });
  it('scores the fastest guesser highest and the drawer per correct guess', () => {
    let s = startDrawing(game(4), 1000);
    s = guess(s, 2, s.word, 2000).state;
    s = guess(s, 1, 'nope', 2500).state;
    s = guess(s, 1, s.word, 3000).state;
    expect(s.scores).toEqual([2 * DRAWER_POINTS, GUESS_POINTS[1], GUESS_POINTS[0], 0]);
    s = markCorrect(s, 3, 4000);
    expect(s.scores[3]).toBe(GUESS_POINTS[2]);
    expect(s.phase).toBe('roundEnd');
    expect(s.ended).toBe('all-guessed');
  });
  it('ignores the drawer guessing, repeat guesses, and guesses outside drawing', () => {
    let s = game(3);
    expect(guess(s, 1, s.word, 0).state).toBe(s); // still revealing
    s = startDrawing(s, 0);
    expect(guess(s, 0, s.word, 1).state).toBe(s); // drawer
    s = guess(s, 1, s.word, 1).state;
    expect(markCorrect(s, 1, 2)).toBe(s);
  });
  it('ends the round when the 60-second timer runs out, not before', () => {
    let s = startDrawing(game(), 0);
    expect(s.endsAt).toBe(ROUND_MS);
    expect(tick(s, ROUND_MS - 1).phase).toBe('drawing');
    s = tick(s, ROUND_MS);
    expect(s.phase).toBe('roundEnd');
    expect(s.ended).toBe('time');
  });
  it('never ends on time when the timer is off', () => {
    const s = startDrawing(game(), 0, null);
    expect(tick(s, 10 * ROUND_MS).phase).toBe('drawing');
  });
  it('skip swaps the word before drawing without returning the skipped prompt', () => {
    const s = game();
    const t = skipWord(s);
    expect(t.word).not.toBe(s.word);
    expect(t.deck).toHaveLength(s.deck.length - 1);
    expect(t.deck).not.toContain(s.word);
    expect(skipWord(startDrawing(s, 0)).word).toBe(s.word);
  });
  it('reports ties as shared wins', () => {
    const s = { ...game(), scores: [8, 8, 3] };
    expect(winners(s)).toEqual([0, 1]);
  });
});

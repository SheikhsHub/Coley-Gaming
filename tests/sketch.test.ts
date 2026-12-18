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
  COUNTDOWN_MS,
  COUNTDOWN_STEP_MS,
  POINT_RACE_ID,
  POINT_RACE_TARGET,
  QUICK_BONUS,
  QUICK_MS,
  SKIP_PENALTY,
  countingDown,
  drawerEarned,
  matchOver,
  parseSketchMatch,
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
    expect(wordsFor(MIX_ID)).toContain('Game Boy');
  });
  it('parses custom words from lines or commas, dropping blanks and repeats', () => {
    expect(parseCustomWords('cat, dog\n\n  cat \nAunt Pat')).toEqual(['cat', 'dog', 'Aunt Pat']);
    expect(wordsFor(CUSTOM_ID, ['a'])).toEqual(['a']);
  });
  it('resolves readable theme labels for drawer and guessers', async () => {
    const { sketchThemeLabel } = await import('../src/games/sketch/words');
    expect(sketchThemeLabel(undefined)).toBe('Everyday things');
    expect(sketchThemeLabel(MIX_ID)).toBe('Everything mixed');
    expect(sketchThemeLabel(CUSTOM_ID)).toBe('Custom words');
    expect(sketchThemeLabel('crew')).toBe('Shared Moments');
    expect(sketchThemeLabel('logos')).toBe('Logos and icons');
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
  it('ends the round on the first correct guess: 10 to the guesser, 5 to the drawer', () => {
    let s = startDrawing(game(4), 1000);
    const live = 1000 + COUNTDOWN_MS;
    s = guess(s, 1, 'nope', live + 40_000).state;
    s = guess(s, 2, s.word, live + 40_000).state;
    expect(s.scores).toEqual([DRAWER_POINTS, 0, GUESS_POINTS, 0]);
    expect(s.phase).toBe('roundEnd');
    expect(s.ended).toBe('first-guess');
    expect(drawerEarned(s)).toBe(5);
    expect(markCorrect(s, 3, live + 41_000)).toBe(s);
  });
  it('gives both players 5 more for a guess in the first 30 seconds', () => {
    let s = startDrawing(game(3), 0);
    s = markCorrect(s, 1, COUNTDOWN_MS + QUICK_MS);
    expect(s.scores).toEqual([DRAWER_POINTS + QUICK_BONUS, GUESS_POINTS + QUICK_BONUS, 0]);
    expect(s.correct[0]!.quick).toBe(true);
    let t = startDrawing(game(3), 0);
    t = markCorrect(t, 1, COUNTDOWN_MS + QUICK_MS + 1);
    expect(t.scores).toEqual([5, 10, 0]);
  });
  it('runs a 3-2-1 before the clock starts', () => {
    const s = startDrawing(game(3), 0);
    expect(countingDown(s, COUNTDOWN_MS - 1)).toBe(true);
    expect(countingDown(s, COUNTDOWN_MS)).toBe(false);
  });
  it('ignores the drawer guessing, repeat guesses, and guesses outside drawing', () => {
    let s = game(3);
    expect(guess(s, 1, s.word, 0).state).toBe(s); // still revealing
    s = startDrawing(s, 0);
    expect(guess(s, 0, s.word, 1).state).toBe(s); // drawer
    s = guess(s, 1, s.word, COUNTDOWN_MS + 1).state;
    expect(markCorrect(s, 1, COUNTDOWN_MS + 2)).toBe(s);
  });
  it('ends the round when the 60-second timer runs out, not before', () => {
    let s = startDrawing(game(), 0);
    expect(s.endsAt).toBe(COUNTDOWN_MS + ROUND_MS);
    expect(tick(s, COUNTDOWN_MS + ROUND_MS - 1).phase).toBe('drawing');
    s = tick(s, COUNTDOWN_MS + ROUND_MS);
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
    expect(t.scores[s.drawer]).toBe(s.scores[s.drawer]! - SKIP_PENALTY);
    expect(t.scores.filter((_, i) => i !== s.drawer)).toEqual(s.scores.filter((_, i) => i !== s.drawer));
    expect(skipWord(startDrawing(s, 0)).word).toBe(s.word);
  });
  it('reports ties as shared wins', () => {
    const s = { ...game(), scores: [8, 8, 3] };
    expect(winners(s)).toEqual([0, 1]);
  });
  it('runs a full 3-2-1 countdown with 3 visible at the start', () => {
    expect(COUNTDOWN_MS).toBe(3_600);
    expect(COUNTDOWN_STEP_MS).toBe(1_200);
    expect(Math.ceil(COUNTDOWN_MS / COUNTDOWN_STEP_MS)).toBe(3);
    expect(Math.ceil((COUNTDOWN_STEP_MS * 2) / COUNTDOWN_STEP_MS)).toBe(2);
    expect(Math.ceil(COUNTDOWN_STEP_MS / COUNTDOWN_STEP_MS)).toBe(1);
  });
  it('supports Point Race (First to 150) and ends once a player hits 150 points', () => {
    expect(parseSketchMatch(POINT_RACE_ID, 2)).toEqual({ targetScore: POINT_RACE_TARGET });
    let s = createGame(2, WORDS, seededRng(2), undefined, [], undefined, POINT_RACE_TARGET);
    expect(s.targetScore).toBe(150);
    // Repeated quick guesses (+15 guesser, +10 drawer) hit 150 in ~12 rounds.
    let roundsPlayed = 0;
    while (s.phase !== 'over' && roundsPlayed < 30) {
      s = startDrawing(s, 0);
      const guesser = (s.drawer + 1) % s.players;
      s = markCorrect(s, guesser, COUNTDOWN_MS + 1000);
      roundsPlayed++;
      if (Math.max(...s.scores) >= 150) expect(matchOver(s)).toBe(true);
      s = nextRound(s);
    }
    expect(s.phase).toBe('over');
    expect(Math.max(...s.scores)).toBeGreaterThanOrEqual(150);
    expect(roundsPlayed).toBeLessThanOrEqual(14);
    // Rooms saved with the old 100-point race keep it.
    expect(parseSketchMatch('race100', 2)).toEqual({ targetScore: 100 });
  });
});

/** Memory Vault: the original study-then-recall rules, checked number for number. */
import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { MV_CARDS, MV_CATS } from '../src/games/memoryvault/library';
import { act, answerOf, createState, makeCard, type MvAction, type MvState } from '../src/games/memoryvault/rules';
import { GAMES } from '../src/games/catalog';
import { PICTURE_PACKS } from '../src/games/clockclash/picturePacks';

let clock = 1000;
const ctx = () => ({ rng: seededRng(3), now: clock });
const go = (s: MvState, a: MvAction) => {
  const r = act(s, a, ctx());
  expect(r.ok).toBe(true);
  return r.state;
};
/** Open the vault and let the study clock run out. */
const toQuiz = (s: MvState) => {
  s = go(s, { kind: 'space' });
  clock += s.study * 1000 + 1;
  return go(s, { kind: 'tick' });
};

describe('Memory Vault', () => {
  it('uses only pictures Porchlight already ships, named, in the original categories', () => {
    expect(MV_CARDS.length).toBe(535);
    expect(MV_CATS.map((c) => c.id)).toEqual(['cartoons', 'videogames', 'toys', 'gadgets', 'candy', 'fashion', 'logos', 'marvel', 'flags']);
    for (const [cat, ref, name] of MV_CARDS) {
      expect(MV_CATS.some((c) => c.id === cat)).toBe(true);
      expect(name.length).toBeGreaterThan(0);
      // The ref is a shipped picture (/pics/<pack>/<n>.webp) whose label is this name.
      const [pack, n] = ref.split('/') as [keyof typeof PICTURE_PACKS, string];
      expect(PICTURE_PACKS[pack][2][Number(n)]?.[0].toLowerCase().replace(/[^a-z0-9]/g, '')).toBe(name.toLowerCase().replace(/[^a-z0-9]/g, ''));
    }
    expect(GAMES.find((g) => g.id === 'memoryvault')?.name).toBe('Memory Vault');
  });

  it('runs Missing, then Square, then Swap in thirds', () => {
    expect(createState(2, { cards: 9 }, ctx()).types).toEqual(['missing', 'missing', 'missing', 'square', 'square', 'square', 'swap', 'swap', 'swap']);
    expect(createState(2, { cards: 6 }, ctx()).types).toEqual(['missing', 'missing', 'square', 'square', 'swap', 'swap']);
  });

  it('a card is nine different pictures from one category; missing reshuffles the other eight', () => {
    const rng = seededRng(11);
    for (let i = 0; i < 40; i++) {
      const c = makeCard(i % 2 ? 'missing' : 'swap', rng);
      expect(new Set(c.pics.map((p) => p[1])).size).toBe(9);
      expect(new Set(c.pics.map((p) => p[0]))).toEqual(new Set([c.cat]));
      expect(c.k2).not.toBe(c.k);
      if (c.type === 'missing') expect([...c.perm!].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((x) => x !== c.k));
      if (c.type === 'swap') expect(answerOf(c)).toBe(`${c.pics[c.k]![2]} and ${c.pics[c.k2]![2]}`);
    }
  });

  it('study, then the vault closes; no buzzing while studying', () => {
    let s = createState(2, { cards: 3, study: 15, sec: 20 }, ctx());
    s = go(s, { kind: 'space' });
    expect(s.phase).toBe('study');
    expect(act(s, { kind: 'buzz', seat: 0 }, ctx()).ok).toBe(false);
    clock += 15_001;
    s = go(s, { kind: 'tick' });
    expect(s.phase).toBe('quiz');
  });

  it('right = full value; wrong = lose half and a steal for half; a wrong steal loses half', () => {
    let s = toQuiz(createState(3, { cards: 3 }, ctx())); // card 1 is a Missing card, 200
    s = go(s, { kind: 'buzz', seat: 0 });
    s = go(s, { kind: 'wrong' });
    expect(s.scores[0]).toBe(-100);
    expect(s.phase).toBe('quiz');
    expect(s.steal).toBe(true);
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'wrong' });
    expect(s.scores[1]).toBe(-100);
    s = go(s, { kind: 'buzz', seat: 2 });
    s = go(s, { kind: 'correct' });
    expect(s.scores[2]).toBe(100);
    expect(s.phase).toBe('reveal');
  });

  it('everyone wrong reveals the answer; time up reveals with nobody scoring', () => {
    let s = toQuiz(createState(2, { cards: 3 }, ctx()));
    s = go(s, { kind: 'buzz', seat: 0 });
    s = go(s, { kind: 'wrong' });
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'wrong' });
    expect(s.phase).toBe('reveal');
    expect(s.notice).toMatch(/Everyone missed/);
    s = go(s, { kind: 'next' });
    s = toQuiz(s);
    clock += s.sec * 1000 + 1;
    s = go(s, { kind: 'tick' });
    expect(s.phase).toBe('reveal');
    expect(s.won).toBeNull();
  });

  it('a tie plays sudden-death glowing squares; first right answer wins', () => {
    let s = createState(2, { cards: 3 }, ctx());
    for (let i = 0; i < 3; i++) {
      s = toQuiz(s);
      clock += s.sec * 1000 + 1;
      s = go(s, { kind: 'tick' });
      s = go(s, { kind: 'next' });
    }
    expect(s.sudden).toBe(true);
    expect(s.cur.type).toBe('square');
    s = toQuiz(s);
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'correct' });
    expect(s.phase).toBe('done');
    expect(s.winner).toBe(1);
  });

  it('pausing keeps the phase to resume to; a paused quiz still takes a buzz', () => {
    let s = toQuiz(createState(2, { cards: 3 }, ctx()));
    s = go(s, { kind: 'space' });
    expect(s.phase).toBe('paused');
    expect(s.resumeTo).toBe('quiz');
    s = go(s, { kind: 'buzz', seat: 0 });
    expect(s.phase).toBe('buzz');
  });
});

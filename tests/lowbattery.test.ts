/** Low Battery: the original Party Pack rules, checked number for number. */
import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { LB_PHRASES } from '../src/games/lowbattery/phrases';
import { ABC, act, canBuyVowel, createState, hiddenCount, recover, solveValue, tLeft, type LbAction, type LbState } from '../src/games/lowbattery/rules';
import { GAMES, gameById } from '../src/games/catalog';

const names = ['Ann', 'Ben', 'Cy'];
let clock = 1000;
const ctx = () => ({ rng: seededRng(5), now: clock, names });
const go = (s: LbState, a: LbAction) => {
  const r = act(s, a, ctx());
  expect(r.ok).toBe(true);
  return r.state;
};
/** A started puzzle with a known phrase. */
function withPhrase(p: string, level: 'medium' | 'challenging' | 'hard' = 'medium', players = 2) {
  let s = createState(players, { level, rounds: 2, sec: 15 }, ctx());
  s = go(s, { kind: 'custom', p });
  return go(s, { kind: 'space' });
}

describe('Low Battery', () => {
  it('ships Sheikh’s phrase bank: unique ids, three levels, every phrase has letters', () => {
    expect(LB_PHRASES.length).toBe(208);
    expect(new Set(LB_PHRASES.map((p) => p.id)).size).toBe(LB_PHRASES.length);
    expect(new Set(LB_PHRASES.map((p) => p.lv))).toEqual(new Set(['medium', 'challenging', 'hard']));
    for (const p of LB_PHRASES) expect(/[A-Z]/.test(p.p.toUpperCase())).toBe(true);
  });

  it('replaces Balloon Pop in the lobby while old Balloon Pop rooms still resolve', () => {
    expect(GAMES.some((g) => g.id === 'hangman')).toBe(false);
    expect(GAMES.some((g) => g.id === 'lowbattery')).toBe(true);
    expect(gameById('hangman')?.name).toBe('Balloon Pop');
  });

  it('battery and values by level: 7/6/5 bars, solve = level + 100 a bar', () => {
    for (const [lv, bars, v] of [['medium', 7, 200], ['challenging', 6, 400], ['hard', 5, 600]] as const) {
      const s = createState(2, { level: lv }, ctx());
      expect(s.bars).toBe(bars);
      expect(solveValue(s)).toBe(v + 100 * bars);
    }
  });

  it('a hit pays per letter and the caller goes again; a miss drains a bar and passes the turn', () => {
    let s = withPhrase('BOB SAYS BYE'); // B ×3
    s = go(s, { kind: 'letter', ch: 'B' });
    expect(s.scores).toEqual([75, 0]);
    expect(s.turn).toBe(0);
    s = go(s, { kind: 'letter', ch: 'Z' });
    expect(s.bars).toBe(6);
    expect(s.missed).toEqual(['Z']);
    expect(s.turn).toBe(1);
    expect(act(s, { kind: 'letter', ch: 'Z' }, ctx()).ok).toBe(false); // already called
  });

  it('vowels cost 50 / 100 / 150, hit or miss', () => {
    let s = withPhrase('BOB SAYS BYE', 'challenging');
    s = go(s, { kind: 'letter', ch: 'A' }); // one A: +50, −100
    expect(s.scores[0]).toBe(-50);
    s = go(s, { kind: 'letter', ch: 'U' }); // miss: −100, turn passes
    expect(s.scores[0]).toBe(-150);
    expect(s.turn).toBe(1);
    let h = withPhrase('HELLO', 'hard');
    h = go(h, { kind: 'letter', ch: 'I' });
    expect(h.scores[0]).toBe(-150);
  });

  it('buzz any time, even on a rival’s turn; a right solve pays level + 100 per bar left', () => {
    let s = withPhrase('GOOD DAY');
    s = go(s, { kind: 'letter', ch: 'Z' }); // 6 bars, Ben to call
    s = go(s, { kind: 'buzz', seat: 0 }); // Ann buzzes on Ben's turn
    expect(s.phase).toBe('solve');
    s = go(s, { kind: 'correct' });
    expect(s.scores[0]).toBe(200 + 600);
    expect(s.phase).toBe('solved');
    expect(s.called).toEqual(ABC.split(''));
  });

  it('a wrong solve loses half, drains a bar and locks that player out until the next letter lights up', () => {
    let s = withPhrase('GOOD DAY');
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'wrong' });
    expect(s.scores[1]).toBe(-100);
    expect(s.bars).toBe(6);
    expect(s.locked).toEqual([false, true]);
    expect(s.phase).toBe('play');
    expect(act(s, { kind: 'buzz', seat: 1 }, ctx()).ok).toBe(false);
    s = go(s, { kind: 'letter', ch: 'D' }); // a hit unlocks everyone
    expect(s.locked).toEqual([false, false]);
  });

  it('a wrong solve by the caller passes the turn; when everyone is locked out, all are freed', () => {
    let s = withPhrase('GOOD DAY');
    s = go(s, { kind: 'buzz', seat: 0 });
    s = go(s, { kind: 'wrong' });
    expect(s.turn).toBe(1);
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'wrong' });
    expect(s.locked).toEqual([false, false]);
  });

  it('at 0% the phone dies and nobody scores; a run-out call drains a bar and passes the turn', () => {
    let s = withPhrase('QUIET', 'hard'); // 5 bars
    for (const ch of ['B', 'C', 'D', 'F']) s = go(s, { kind: 'letter', ch });
    expect(s.bars).toBe(1);
    s = go(s, { kind: 'letter', ch: 'G' });
    expect(s.phase).toBe('dead');
    expect(s.res).toEqual({ who: null });

    let t = withPhrase('QUIET');
    const start = clock;
    clock = start + 14000;
    expect(act(t, { kind: 'tick' }, ctx()).ok).toBe(false);
    clock = start + 15001;
    t = go(t, { kind: 'tick' });
    expect(t.bars).toBe(6);
    expect(t.turn).toBe(1);
    expect(t.notice).toMatch(/Ann ran out of time/);
    expect(tLeft(t.timer, clock)).toBe(15000);
  });

  it('lighting the last letter hands the solve to the caller; the Game Master tools work', () => {
    let s = withPhrase('AB');
    s = go(s, { kind: 'letter', ch: 'B' });
    s = go(s, { kind: 'charge' });
    expect(s.bars).toBe(8); // up to two over the start
    s = go(s, { kind: 'charge' });
    s = go(s, { kind: 'charge' });
    expect(s.bars).toBe(9);
    s = go(s, { kind: 'hint' }); // reveals A, no points, and the last letter → solve
    expect(s.phase).toBe('solve');
    expect(s.solver).toBe(0);
    expect(s.scores[0]).toBe(25);
    expect(hiddenCount(s)).toBe(0);
  });

  it('skip scores nothing; a tie after the last puzzle plays sudden death; undo comes back paused', () => {
    let s = createState(2, { rounds: 1 }, ctx());
    s = go(s, { kind: 'skip' });
    expect(s.res?.skipped).toBe(true);
    s = go(s, { kind: 'next' });
    expect(s.sudden).toBe(true);
    expect(s.phase).toBe('ready');
    s = go(s, { kind: 'custom', p: 'Grandma’s curry goat', cat: 'Food' });
    expect(s.p).toBe('GRANDMA’S CURRY GOAT');
    expect(s.cat).toBe('Food');
    s = go(s, { kind: 'space' });
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'correct' });
    s = go(s, { kind: 'next' });
    expect(s.phase).toBe('done');
    expect(s.winner).toBe(1);
    const playing = withPhrase('HELLO');
    expect(recover(playing, clock).phase).toBe('paused');
  });

  it('draws without repeats in a match and prefers phrases not seen before', () => {
    let s = createState(3, { rounds: 30, level: 'hard' }, ctx());
    const seen = new Set<string>();
    for (let i = 0; i < 25; i++) {
      expect(seen.has(s.used.at(-1)!)).toBe(false);
      seen.add(s.used.at(-1)!);
      s = go(s, { kind: 'skip' });
      s = go(s, { kind: 'next' });
    }
    const hard = LB_PHRASES.filter((p) => p.lv === 'hard').map((p) => p.id);
    const fresh = createState(2, { level: 'hard' }, { ...ctx(), seen: new Set(hard.slice(1)) });
    expect(fresh.used[0]).toBe(hard[0]);
  });

  it('spreads categories and avoids the last match’s phrases even when the RNG repeats', () => {
    let s = createState(2, { rounds: 8 }, ctx());
    const categories = [s.cat];
    for (let i = 0; i < 7; i++) {
      s = go(go(s, { kind: 'skip' }), { kind: 'next' });
      expect(categories.slice(-2)).not.toContain(s.cat);
      categories.push(s.cat);
    }
    const rematch = createState(2, { rounds: 8 }, { ...ctx(), seen: new Set(s.used) });
    expect(s.used).not.toContain(rematch.used[0]);
  });

  it('adjusts Adaptive for human hits and misses across phrases', () => {
    let s = createState(2, { level: 'adaptive', rounds: 5 }, ctx());
    s = go(s, { kind: 'custom', p: 'BEACH PARTY' });
    s = go(s, { kind: 'space' });
    for (const ch of ['B', 'C', 'P']) s = go(s, { kind: 'letter', ch });
    expect(s.adaptive?.level).toBe(2);
    s = go(go(s, { kind: 'skip' }), { kind: 'next', custom: { p: 'BEACH PARTY' } });
    expect(s.level).toBe('challenging');
    s = go(s, { kind: 'space' });
    for (const ch of ['X', 'Z', 'Q']) s = go(s, { kind: 'letter', ch });
    expect(s.adaptive?.level).toBe(1);
  });

  it('at −100 or below a player may not buy a vowel, only call consonants', () => {
    let s = withPhrase('NAP TIME');
    const t = s.turn;
    s = { ...s, scores: s.scores.map((v, j) => (j === t ? -100 : v)) };
    expect(canBuyVowel(s, t)).toBe(false);
    const r = act(s, { kind: 'letter', ch: 'A' }, ctx());
    expect(r.ok).toBe(false);
    expect(r.state.notice).toMatch(/vowel/);
    expect(r.state.called).not.toContain('A');
    expect(r.state.scores[t]).toBe(-100);
    s = go(s, { kind: 'letter', ch: 'N' }); // consonants still allowed
    expect(s.called).toContain('N');
    // At −50 a vowel can still be bought.
    s = { ...s, scores: s.scores.map((v, j) => (j === s.turn ? -50 : v)) };
    expect(canBuyVowel(s, s.turn)).toBe(true);
  });
});

describe('Low Battery for bigger families', () => {
  it('seats up to six and refuses seven', () => {
    const s = createState(6, {}, ctx());
    expect(s.scores).toHaveLength(6);
    expect(s.locked).toHaveLength(6);
    expect(() => createState(7, {}, ctx())).toThrow(/2–6/);
  });
});

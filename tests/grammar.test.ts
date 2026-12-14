/** Grammar & Spelling: the original points-mode buzzer rules, checked number for number. */
import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { GS_QUESTIONS } from '../src/games/grammar/questions';
import { act, cardOf, createState, eligible, half, inHead, recover, val, type GsAction, type GsState } from '../src/games/grammar/rules';
import { GAMES } from '../src/games/catalog';

const names = ['Ann', 'Ben', 'Cy'];
let clock = 1000;
const ctx = () => ({ rng: seededRng(9), now: clock, names });
const go = (s: GsState, a: GsAction) => {
  const r = act(s, a, ctx());
  expect(r.ok).toBe(true);
  return r.state;
};
/** A fixed-level match (no head start), already showing question 1. */
const live = (opts: Parameters<typeof createState>[1] = {}, n = 2) => go(createState(n, { mode: '2', cap: 4, ...opts }, ctx()), { kind: 'space' });
/** Force the current card to a given question id (tests only). */
const withCard = (s: GsState, id: string): GsState => ({ ...s, card: id });

describe('Grammar & Spelling', () => {
  it('ships the original grammar bank, screened: no family names, valid answers', () => {
    // 398 original questions plus 32 real-life mistakes (signs, cakes, group chats).
    expect(GS_QUESTIONS.length).toBe(430);
    expect(GS_QUESTIONS.filter((q) => q.id.startsWith('tp-wild-'))).toHaveLength(32);
    expect(new Set(GS_QUESTIONS.map((q) => q.id)).size).toBe(GS_QUESTIONS.length);
    expect(new Set(GS_QUESTIONS.map((q) => q.t))).toEqual(new Set(['fixit', 'colloc', 'spot', 'spell']));
    const all = JSON.stringify(GS_QUESTIONS);
    expect(all).not.toMatch(/dorian|donyah|dhaniah|jamaica|\bomar\b|damn/i);
    for (const q of GS_QUESTIONS) {
      expect([1, 2, 3]).toContain(q.lvl);
      if (q.t === 'colloc') expect(q.options).toContain(q.a);
      if (q.kind === 'find') expect(q.options).toContain(q.wrong);
      if (q.kind === 'para') expect(q.fixes!.length).toBeGreaterThan(1);
    }
    expect(GAMES.find((g) => g.id === 'grammar')?.name).toBe('Teacher’s Pet');
  });

  it('values: Medium 200, Challenging 400, Hard 600; a wrong answer loses half and opens a steal for half', () => {
    let s = live();
    expect(val(s)).toBe(cardOf(s).lvl * 200);
    s = go(s, { kind: 'buzz', seat: 0 });
    const v = val(s);
    s = go(s, { kind: 'wrong' });
    expect(s.scores[0]).toBe(-half(v));
    expect(s.phase).toBe('steal');
    expect(eligible(s)).toEqual([1]);
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'correct' });
    expect(s.scores[1]).toBe(half(v));
    expect(s.phase).toBe('result');
  });

  it('a locked-out player cannot buzz again; everyone wrong reveals the answer', () => {
    let s = live({}, 3);
    s = go(s, { kind: 'buzz', seat: 0 });
    s = go(s, { kind: 'wrong' });
    expect(act(s, { kind: 'buzz', seat: 0 }, ctx()).ok).toBe(false);
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'wrong' });
    s = go(s, { kind: 'buzz', seat: 2 });
    s = go(s, { kind: 'wrong' });
    expect(s.phase).toBe('result');
    expect(s.result?.who).toBeNull();
  });

  it('fix the paragraph: partial credit per mistake found, rounded to 50', () => {
    const para = GS_QUESTIONS.find((q) => q.kind === 'para' && q.lvl === 2 && q.fixes!.length === 4)!;
    let s = withCard(live(), para.id);
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'partial', found: 3 });
    expect(s.scores[1]).toBe(Math.round((400 * 3) / 4 / 50) * 50); // 300
    expect(s.result?.text).toBe('found 3 of 4');
  });

  it('Double Down: declared before the question, once, doubles right or wrong', () => {
    let s = createState(2, { mode: '3', cap: 4, power: 1 }, ctx());
    s = go(s, { kind: 'power', seat: 0 });
    expect(act(s, { kind: 'power', seat: 0 }, ctx()).ok).toBe(false);
    s = go(s, { kind: 'space' });
    s = go(s, { kind: 'buzz', seat: 0 });
    s = go(s, { kind: 'wrong' });
    expect(s.scores[0]).toBe(-half(val(s)) * 2);
    expect(s.power[0]).toBe(0);
  });

  it('the last question is the Red Pen Finale (double); ties go to sudden death, first right answer wins', () => {
    let s = createState(2, { mode: '1', cap: 4 }, ctx());
    for (let q = 1; q <= 4; q++) {
      expect(s.final).toBe(q === 4);
      s = go(s, { kind: 'space' });
      s = go(s, { kind: 'giveup' });
      s = go(s, { kind: 'next' });
    }
    expect(s.sudden).toBe(true);
    expect(s.lead).toEqual([0, 1]);
    expect(s.final).toBe(false);
    s = go(s, { kind: 'space' });
    s = go(s, { kind: 'buzz', seat: 0 });
    s = go(s, { kind: 'wrong' }); // no points in sudden death, just locked out
    expect(s.scores).toEqual([0, 0]);
    s = go(s, { kind: 'buzz', seat: 1 });
    s = go(s, { kind: 'correct' });
    s = go(s, { kind: 'next' });
    expect(s.phase).toBe('done');
    expect(s.winner).toBe(1);
  });

  it('matched levels rotate questions between players with a head start; early buzzes are not counted', () => {
    let s = createState(2, { mode: 'matched', cap: 6, levels: [1, 3], hs: 3, shot: 25 }, ctx());
    const aim = s.aim!;
    expect([0, 1]).toContain(aim);
    expect(cardOf(s).lvl).toBe([1, 3][aim]);
    s = go(s, { kind: 'space' });
    expect(inHead(s, clock)).toBe(true);
    const other = 1 - aim;
    const early = act(s, { kind: 'buzz', seat: other }, ctx());
    expect(early.ok).toBe(false);
    expect(early.state.notice).toMatch(/head start/);
    clock += 3100;
    s = go(s, { kind: 'tick' }); // head start over: everyone may buzz
    expect(inHead(s, clock)).toBe(false);
    s = go(s, { kind: 'buzz', seat: other });
    s = go(s, { kind: 'correct' });
    s = go(s, { kind: 'next' });
    expect(s.aim).toBe(other);
  });

  it('players set their own level before question 1; equal levels mean no head start', () => {
    let s = createState(2, { mode: 'matched', cap: 6 }, ctx());
    expect(s.aim).toBeNull(); // everyone defaults to Hard
    s = go(s, { kind: 'setLevel', seat: 0, lvl: 1 });
    expect(s.sideLvl).toEqual([1, 3]);
    expect(s.aim).not.toBeNull();
    expect(s.q).toBe(1);
    s = go(s, { kind: 'space' });
    expect(act(s, { kind: 'setLevel', seat: 1, lvl: 2 }, ctx()).ok).toBe(false);
  });

  it('clocks: no buzz in time ends the question; an answer timeout counts as wrong; undo comes back paused', () => {
    let s = live({ shot: 10, ans: 5, stealSec: 4 });
    clock += 10_001;
    s = go(s, { kind: 'tick' });
    expect(s.phase).toBe('result');
    s = go(s, { kind: 'next' });
    s = go(s, { kind: 'space' });
    s = go(s, { kind: 'buzz', seat: 0 });
    const v = val(s);
    clock += 5001;
    const r = act(s, { kind: 'tick' }, ctx());
    expect(r.state.notice).toMatch(/Out of time/);
    expect(r.state.scores[0]).toBe(-half(v));
    expect(r.state.phase).toBe('steal');
    const back = recover({ ...s, phase: 'live', timer: { total: 1, left: 1, at: clock } }, clock);
    expect(back.phase).toBe('paused');
  });

  it('updates Adaptive from judged human answers and uses the new level on the next question', () => {
    let s = live({ mode: 'adaptive', cap: 10 });
    expect(cardOf(s).lvl).toBe(1);
    for (let i = 0; i < 3; i++) {
      s = go(go(s, { kind: 'buzz', seat: 0 }), { kind: 'correct' });
      s = go(go(s, { kind: 'next' }), { kind: 'space' });
    }
    expect(cardOf(s).lvl).toBe(2);
    for (let i = 0; i < 3; i++) {
      s = go(go(s, { kind: 'buzz', seat: 0 }), { kind: 'wrong' });
      clock += s.stealSec * 1000 + 1;
      s = go(s, { kind: 'tick' });
      s = go(go(s, { kind: 'next' }), { kind: 'space' });
    }
    expect(cardOf(s).lvl).toBe(1);
  });

  it('never repeats an answer in a match; swap draws a new question', () => {
    let s = createState(2, { mode: 'climb', cap: 24 }, ctx());
    const seen = new Set<string>();
    for (let q = 0; q < 24; q++) {
      const a = cardOf(s).a.toLowerCase().replace(/[^a-z0-9]/g, '');
      expect(seen.has(a)).toBe(false);
      seen.add(a);
      s = go(s, { kind: 'space' });
      s = go(s, { kind: 'giveup' });
      if (q < 23) s = go(s, { kind: 'next' });
    }
    let t = createState(2, { mode: '2', cap: 4 }, ctx());
    const before = t.card;
    t = go(t, { kind: 'skip' });
    expect(t.card).not.toBe(before);
    expect(t.q).toBe(1);
  });
});

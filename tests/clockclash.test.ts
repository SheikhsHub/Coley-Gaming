import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { playComputerTurn, playMove, startSession, tick } from '../src/engine/session';
import { createTimer } from '../src/engine/timer';
import { norm } from '../src/games/answers';
/// <reference types="vite/client" />
import { PACKS, PACK_IDS, PICTURE_IDS, PICTURE_SKIP, WORD_IDS, toRoman } from '../src/games/clockclash/packs';
import { WRONG_MS, applyMove, cardOf, choicesFor, clockRules, createState, type ClockState } from '../src/games/clockclash/rules';

const rng = seededRng(7);
const pick = (s: ClockState, right: boolean) => ({ kind: 'pick' as const, choice: right ? s.correct : (s.correct + 1) % s.choices.length });

describe('Clock Clash packs', () => {
  it('has every pack filled, with no blank cards', () => {
    for (const id of PACK_IDS) {
      const cards = PACKS[id].cards;
      expect(cards.length, id).toBeGreaterThanOrEqual(36);
      for (const c of cards) expect((c.q || c.img) && c.a, `${id}: ${c.q}`).toBeTruthy();
    }
  });

  it('has an image file for every picture card', () => {
    const files = new Set(Object.keys(import.meta.glob('../public/pics/**/*.webp')).map((f) => f.replace('../public', '')));
    for (const id of PICTURE_IDS) for (const c of PACKS[id].cards) expect(files.has(c.img!), c.img).toBe(true);
    // Skipped cards keep their picture files so every other card's picture stays in place.
    expect(files.size).toBe(PICTURE_IDS.reduce((n, id) => n + PACKS[id].cards.length, 0) + PICTURE_SKIP.size);
    const shown = PICTURE_IDS.flatMap((id) => PACKS[id].cards.map((c) => c.a));
    for (const name of PICTURE_SKIP) expect(shown, name).not.toContain(name);
  });

  it('keeps the dropped cards out', () => {
    const all = WORD_IDS.flatMap((id) => PACKS[id].cards.map((c) => `${c.q} ${c.a}`.toLowerCase()));
    for (const bad of ['netflix', 'lmao', 'sexually', 'byob', 'oh my god']) expect(all.some((t) => t.includes(bad)), bad).toBe(false);
  });

  it('writes Roman numerals correctly', () => {
    expect([4, 9, 14, 40, 49, 90, 99, 1999, 2024].map(toRoman)).toEqual(['IV', 'IX', 'XIV', 'XL', 'XLIX', 'XC', 'XCIX', 'MCMXCIX', 'MMXXIV']);
  });

  it('offers four different choices, exactly one of them right', () => {
    const r = seededRng(3);
    for (const id of PACK_IDS) {
      const pool = PACKS[id].cards;
      for (const card of pool) {
        const { choices, correct } = choicesFor(card, pool, r);
        expect(choices, `${id}: ${card.q}`).toHaveLength(4);
        expect(new Set(choices.map(norm)).size).toBe(4);
        expect(choices[correct]).toBe(card.a);
        const right = new Set([card.a, ...card.alt].map(norm));
        expect(choices.filter((c) => right.has(norm(c))), `${id}: ${card.q}`).toHaveLength(1);
      }
    }
  });

  it('labels symbols that share a glyph', () => {
    const f = PACKS.symbols.cards.filter((c) => c.q === 'F');
    expect(f.length).toBeGreaterThan(1);
    expect(new Set(f.map((c) => c.hint)).size).toBe(f.length);
  });
});

describe('Clock Clash rules', () => {
  it('passes the clock on a right answer and keeps it on a wrong one', () => {
    let s = createState(3, { clock: 30 }, rng);
    expect(s.turn).toBe(0);
    s = applyMove(s, 0, pick(s, true), rng, { remainingMs: 27_000 }).state;
    expect(s.turn).toBe(1);
    expect(s.clocks[0]).toBe(27_000);
    expect(s.right[0]).toBe(1);
    const card = cardOf(s);
    s = applyMove(s, 1, pick(s, false), rng, { remainingMs: 20_000 }).state;
    expect(s.turn).toBe(1);
    expect(s.clocks[1]).toBe(20_000 - WRONG_MS);
    expect(s.flash).toMatchObject({ seat: 1, ok: false, answer: card.a });
  });

  it('rejects taps out of turn and late taps for an old card', () => {
    const s = createState(2, {}, rng);
    expect(() => applyMove(s, 1, pick(s, true), rng)).toThrow();
    expect(() => applyMove(s, 0, { ...pick(s, true), at: '0:99' }, rng)).toThrow();
  });

  it('knocks out a player whose bank runs dry; the last one standing wins the round', () => {
    let s = createState(2, { rounds: 3 }, rng);
    s = applyMove(s, 0, pick(s, false), rng, { remainingMs: 2000 }).state;
    expect(s.round).toBe(1);
    expect(s.roundWins).toEqual([0, 1]);
    expect(s.last?.winner).toBe(1);
    // The next round resets every bank, and the next player starts.
    expect(s.clocks).toEqual([30_000, 30_000]);
    expect(s.alive).toEqual([true, true]);
    expect(s.turn).toBe(1);
  });

  it('a timeout knocks out the player on the clock', () => {
    const s = createState(3, {}, rng);
    const t = clockRules.onTimeout(s, 0);
    expect(t.state.alive).toEqual([false, true, true]);
    expect(t.state.turn).toBe(1);
    expect(t.events.some((e) => e.kind === 'out')).toBe(true);
  });

  it('most round wins takes the match, ties broken by right answers', () => {
    let s = createState(2, { rounds: 3, pack: 'times' }, rng);
    s = { ...s, roundWins: [1, 1], right: [5, 9], round: 2, turn: 0 };
    const t = applyMove(s, 0, pick(s, false), rng, { remainingMs: 100 });
    expect(t.state.result).toEqual({ kind: 'won', winners: [1] });
  });

  it('plays a pack per round, the same pack when one is chosen', () => {
    expect(createState(2, { rounds: 5, pack: 'roman' }, rng).packs).toEqual(['roman', 'roman', 'roman', 'roman', 'roman']);
    expect(new Set(createState(2, { rounds: 5 }, rng).packs).size).toBe(5);
    expect(createState(2, { rounds: 5, pack: 'mixed-pictures' }, rng).packs.every((p) => p.startsWith('p-'))).toBe(true);
  });
});

describe('Clock Clash on the session clock', () => {
  const seats = [{ kind: 'human' as const }, { kind: 'human' as const }];

  it('times every turn from the bank, even with the timer switch off', () => {
    let s = startSession(clockRules, seats, { clock: 30 }, createTimer(false, 5000), rng, 0);
    expect(s.timer.deadline).toBe(30_000);
    s = playMove(clockRules, s, 0, pick(s.game, true), rng, 4000);
    expect(s.game.clocks[0]).toBe(26_000);
    // Player 2's own full bank starts now.
    expect(s.timer.deadline).toBe(4000 + 30_000);
    s = playMove(clockRules, s, 1, pick(s.game, false), rng, 10_000);
    expect(s.game.clocks[1]).toBe(24_000 - WRONG_MS);
    expect(s.timer.deadline).toBe(10_000 + 21_000);
    // Player 1's bank is waiting, untouched, for their next turn.
    s = playMove(clockRules, s, 1, pick(s.game, true), rng, 11_000);
    expect(s.timer.deadline).toBe(11_000 + 26_000);
    s = tick(clockRules, s, 11_000 + 26_000);
    // Player 1 ran dry, so player 2 takes round 1 and round 2 begins.
    expect(s.game.roundWins).toEqual([0, 1]);
    expect(s.game.round).toBe(1);
  });

  it('a computer pays thinking time and a match always finishes', () => {
    const r = seededRng(11);
    let s = startSession(clockRules, [{ kind: 'computer', level: 'simple' }, { kind: 'computer', level: 'challenging' }], { rounds: 3 }, createTimer(true), r, 0);
    for (let i = 0; i < 2000 && s.status.kind === 'playing'; i++) s = playComputerTurn(clockRules, s, r, i);
    expect(s.status.kind).toBe('won');
    expect(s.game.roundWins.reduce((a, b) => a + b, 0)).toBe(3);
  });
});

/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { playComputerTurn, startSession } from '../src/engine/session';
import { createTimer } from '../src/engine/timer';
import { CARDS, applyMove, cardOf, createState, isRight, onTimeout, pointsAt, pixelRules } from '../src/games/pixel/rules';

const rng = seededRng(5);

describe('Pixel Rewind', () => {
  it('has a picture file for every card', () => {
    const files = new Set(Object.keys(import.meta.glob('../public/pics/**/*.webp')).map((f) => f.replace('../public', '')));
    expect(CARDS.length).toBe(741);
    for (const c of CARDS) expect(files.has(c.img), c.img).toBe(true);
  });

  it('accepts the answer, aliases, small typos and a long last name', () => {
    const krabs = CARDS.find((c) => c.a === 'Mr. Krabs')!;
    expect(isRight(krabs, 'mr krabs')).toBe(true);
    expect(isRight(krabs, 'Krabs')).toBe(true);
    const sponge = CARDS.find((c) => c.a === 'SpongeBob SquarePants')!;
    expect(isRight(sponge, 'spongebob')).toBe(true);
    expect(isRight(sponge, 'Patrick')).toBe(false);
  });

  it('scores more for an early answer and sits out a wrong one', () => {
    let s = createState(3, {}, rng);
    s = applyMove(s, 1, { kind: 'answer', text: 'definitely not this' }).state;
    expect(s.out).toEqual([1]);
    s = applyMove(s, 0, { kind: 'pass' }).state;
    s = applyMove(s, 2, { kind: 'pass' }).state;
    expect(s.step).toBe(1);
    const t = applyMove(s, 2, { kind: 'answer', text: cardOf(s).a });
    expect(t.state.scores).toEqual([0, 0, pointsAt(1)]);
    expect(t.state.idx).toBe(1);
    expect(t.state.last?.winner).toBe(2);
  });

  it('nobody scores after the sharpest step runs out', () => {
    let s = createState(2, {}, rng);
    for (let k = 0; k < 5; k++) s = onTimeout(s).state;
    expect(s.idx).toBe(1);
    expect(s.last?.winner).toBe(null);
  });

  it('picks only the chosen category, and Mixed spreads them', () => {
    expect(createState(2, { cat: 'flags', pictures: 12 }, rng).deck.slice(0, 12).every((i) => CARDS[i]!.cat === 'flags')).toBe(true);
    const mixed = createState(2, { pictures: 12 }, rng);
    expect(new Set(mixed.deck.slice(0, 9).map((i) => CARDS[i]!.cat)).size).toBe(9);
  });

  it('computers finish a game', () => {
    const r = seededRng(9);
    let s = startSession(pixelRules, [{ kind: 'computer', level: 'simple' }, { kind: 'computer', level: 'challenging' }], { pictures: 8 }, createTimer(true), r, 0);
    for (let i = 0; i < 500 && s.status.kind === 'playing'; i++) s = playComputerTurn(pixelRules, s, r, i);
    expect(s.status.kind).toBe('won');
  });
});

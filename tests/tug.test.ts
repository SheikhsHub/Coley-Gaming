/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { playComputerTurn, startSession } from '../src/engine/session';
import { createTimer } from '../src/engine/timer';
import { LINE, PUZZLES, applyMove, createState, isRight, onTimeout, puzzleOf, tugRules, type TugState } from '../src/games/tug/rules';

const rng = seededRng(7);
const win = (s: TugState, seat: number) => applyMove(s, seat, { kind: 'answer', text: puzzleOf(s).a }).state;

describe('Tug of War', () => {
  it('has a picture file for every picture puzzle, and no family names', () => {
    const files = new Set(Object.keys(import.meta.glob('../public/pics/**/*.webp')).map((f) => f.replace('../public', '')));
    const pics = PUZZLES.filter((p) => p.img);
    expect(pics.length).toBeGreaterThan(100);
    for (const p of pics) expect(files.has(p.img), p.img).toBe(true);
    const text = JSON.stringify(PUZZLES).toLowerCase();
    for (const name of ['dorian', 'donyah', 'dhaniah']) expect(text.includes(name), name).toBe(false);
  });

  it('gives every puzzle something to show', () => {
    for (const p of PUZZLES) expect(Boolean(p.img || p.show.trim()), `${p.t}: ${p.a}`).toBe(true);
    for (const p of PUZZLES.filter((x) => x.t === 'spell')) expect(p.show.toLowerCase(), p.a).not.toBe(p.a.toLowerCase());
  });

  it('wants exact spelling and patterns, but forgives a typo on a name', () => {
    const spell = PUZZLES.find((p) => p.t === 'spell' && p.a.length > 6)!;
    expect(isRight(spell, spell.a.toUpperCase())).toBe(true);
    expect(isRight(spell, spell.a.slice(0, -1))).toBe(false);
    const photo = PUZZLES.find((p) => p.t === 'photo' && p.a.length > 8)!;
    expect(isRight(photo, photo.a.slice(0, -1))).toBe(true);
  });

  it('pulls toward the right answer, and a wrong one gives a step and a lockout', () => {
    let s = createState(2, {}, rng);
    s = win(s, 0);
    expect(s.knot).toBe(-1);
    expect(s.idx).toBe(1);
    s = applyMove(s, 0, { kind: 'answer', text: 'zzzz nope' }).state;
    expect(s.knot).toBe(0);
    expect(s.out).toEqual([0]);
    expect(() => applyMove(s, 0, { kind: 'pass' })).toThrow();
    s = win(s, 1);
    expect(s.knot).toBe(1);
    expect(s.pulls).toEqual([1, 1]);
  });

  it('rejects an answer for a puzzle that has moved on', () => {
    const s = createState(2, {}, rng);
    expect(() => applyMove(s, 0, { kind: 'pass', at: '3' })).toThrow();
  });

  it('wins at the line', () => {
    let s = createState(2, { limit: 25 }, rng);
    for (let k = 0; k < LINE; k++) s = win(s, 1);
    expect(s.result).toEqual({ kind: 'won', winners: [1] });
  });

  it('after the limit the knot side wins, and level goes to sudden death', () => {
    let s = createState(2, { limit: 15 }, rng);
    for (let k = 0; k < 14; k++) s = onTimeout(s).state;
    s = win(s, 0);
    expect(s.result).toEqual({ kind: 'won', winners: [0] });
    let t = createState(2, { limit: 15 }, rng);
    for (let k = 0; k < 15; k++) t = onTimeout(t).state;
    expect(t.result.kind).toBe('playing');
    expect(t.idx).toBe(15);
    t = win(t, 1);
    expect(t.result).toEqual({ kind: 'won', winners: [1] });
  });

  it('filters by kind and level', () => {
    const pics = createState(2, { kinds: 'pictures' }, rng);
    expect(pics.deck.every((i) => ['photo', 'rebus'].includes(PUZZLES[i]!.t))).toBe(true);
    const words = createState(2, { kinds: 'words', level: '3' }, rng);
    expect(words.deck.length).toBeGreaterThan(0);
    expect(words.deck.every((i) => !['photo', 'rebus'].includes(PUZZLES[i]!.t) && PUZZLES[i]!.lvl === 3)).toBe(true);
  });

  it('computers finish a game', () => {
    const r = seededRng(9);
    let s = startSession(tugRules, [{ kind: 'computer', level: 'simple' }, { kind: 'computer', level: 'challenging' }], { limit: 15 }, createTimer(true), r, 0);
    for (let i = 0; i < 500 && s.status.kind === 'playing'; i++) s = playComputerTurn(tugRules, s, r, i);
    expect(['won', 'draw']).toContain(s.status.kind);
  });
});

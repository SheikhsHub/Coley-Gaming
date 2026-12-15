/**
 * Memory Vault: Sheikh's original study-then-recall game (code/memory-vault/game.js), ported rule for
 * rule. A Game Master runs it on one device; 2 or 3 players buzz and answer out loud.
 *
 * - Nine labeled pictures from one category appear. Everyone studies them until the clock runs out.
 * - The vault closes and one of three tests appears: What's missing? (200), What was in the glowing
 *   square? (400), or Two pictures swapped, name both (600). The match runs Missing, then Square,
 *   then Swap cards, in thirds.
 * - Buzz to answer. Right = full value. Wrong = lose half, and anyone still in may steal for +half.
 *   A wrong steal loses half too.
 * - Highest score after the last card wins. A tie goes to sudden-death glowing squares: first right
 *   answer wins.
 */
import type { Rng } from '../../engine/types';
import { shuffle } from '../../engine/rng';
import { pcDone, pcMake, pcRunning, pcStart, pcStop, type PauseClock } from '../../engine/pauseClock';
import { MV_CARDS, MV_CATS } from './library';

export type MvType = 'missing' | 'square' | 'swap';
export const MV_TYPES: Record<MvType, { v: number; title: string; ask: string }> = {
  missing: { v: 200, title: "What's missing?", ask: 'One picture is gone and the rest moved. Name the missing one.' },
  square: { v: 400, title: 'What was in the glowing square?', ask: 'Name the picture that was in the glowing square.' },
  swap: { v: 600, title: 'Two pictures swapped!', ask: 'Two pictures traded places. Name both.' },
};
export const MV_TIER: Record<number, string> = { 200: 'Apprentice', 400: 'Tactician', 600: 'Grandmaster' };
export type MvPhase = 'ready' | 'study' | 'paused' | 'quiz' | 'buzz' | 'reveal' | 'done';
export type MvSound = 'whoosh' | 'rewind' | 'buzz' | 'correct' | 'wrong' | 'drumroll' | 'fanfare';

/** A picture: [category, ref under /pics, name]. */
export type MvPic = (typeof MV_CARDS)[number];
const CATS = MV_CATS.filter((c) => c.n >= 12).map((c) => c.id);
export const picSrc = (p: MvPic) => `/pics/${p[1]}.webp`;

export interface MvCard {
  type: MvType;
  cat: string;
  pics: MvPic[];
  /** The answer square, and for a swap the second one. */
  k: number;
  k2: number;
  /** For "missing": the other eight, reshuffled. */
  perm?: number[];
}

export interface MvState {
  n: number;
  types: MvType[];
  idx: number;
  study: number;
  sec: number;
  sudden: boolean;
  lead: number[] | null;
  scores: number[];
  log: { who: number; n: number; label: string }[];
  cur: MvCard;
  phase: MvPhase;
  resumeTo: 'study' | 'quiz' | null;
  timer: PauseClock;
  buzz: number | null;
  locked: boolean[];
  steal: boolean;
  won: number | null;
  winner: number | null;
  notice: string;
}

export type MvAction = { kind: 'space' | 'next' | 'correct' | 'wrong' | 'tick' } | { kind: 'buzz'; seat: number };
export interface MvCtx {
  rng: Rng;
  now: number;
}
export interface MvResult {
  state: MvState;
  ok: boolean;
  sounds: MvSound[];
}

function draw(pool: MvPic[], k: number, rng: Rng): MvPic[] {
  return shuffle([...pool], rng).slice(0, k);
}

export function makeCard(type: MvType, rng: Rng): MvCard {
  const cat = CATS[Math.floor(rng() * CATS.length)]!;
  let pics = draw(MV_CARDS.filter((c) => c[0] === cat), 9, rng);
  if (pics.length < 9) pics = pics.concat(draw(MV_CARDS.filter((c) => c[0] !== 'flags' && !pics.includes(c)), 9 - pics.length, rng));
  const k = Math.floor(rng() * 9);
  const k2 = (k + 1 + Math.floor(rng() * 8)) % 9;
  const card: MvCard = { type, cat, pics, k, k2 };
  if (type === 'missing') card.perm = shuffle(Array.from({ length: 9 }, (_, i) => i).filter((i) => i !== k), rng);
  return card;
}

export const answerOf = (c: MvCard) => (c.type === 'swap' ? `${c.pics[c.k]![2]} and ${c.pics[c.k2]![2]}` : c.pics[c.k]![2]);
export const catTitle = (id: string) => MV_CATS.find((c) => c.id === id)?.title ?? id;
export const valueOf = (s: Pick<MvState, 'cur'>) => MV_TYPES[s.cur.type].v;

function load(s: MvState, rng: Rng): MvState {
  const cur = makeCard(s.sudden ? 'square' : s.types[s.idx]!, rng);
  return {
    ...s,
    cur,
    timer: pcMake(s.study * 1000),
    buzz: null,
    locked: s.scores.map((_, i) => (s.sudden && s.lead ? !s.lead.includes(i) : false)),
    steal: false,
    won: null,
    resumeTo: null,
    phase: 'ready',
  };
}

export function createState(n: number, opts: { cards?: number; study?: number; sec?: number }, ctx: MvCtx): MvState {
  const players = Math.max(2, Math.min(3, n));
  const count = opts.cards ?? 9;
  const order: MvType[] = ['missing', 'square', 'swap'];
  const types = Array.from({ length: count }, (_, i) => order[Math.min(2, Math.floor((i * 3) / count))]!);
  const base: MvState = {
    n: players,
    types,
    idx: 0,
    study: opts.study ?? 15,
    sec: opts.sec ?? 20,
    sudden: false,
    lead: null,
    scores: Array(players).fill(0),
    log: [],
    cur: makeCard('missing', ctx.rng),
    phase: 'ready',
    resumeTo: null,
    timer: pcMake(1),
    buzz: null,
    locked: Array(players).fill(false),
    steal: false,
    won: null,
    winner: null,
    notice: '',
  };
  return load(base, ctx.rng);
}

export function act(state: MvState, a: MvAction, ctx: MvCtx): MvResult {
  const { now, rng } = ctx;
  let s: MvState = { ...state, notice: a.kind === 'tick' ? state.notice : '' };
  const sounds: MvSound[] = [];
  const done = (ok = true): MvResult => ({ state: ok ? s : state, ok, sounds: ok ? sounds : [] });
  const v = valueOf(s);
  const award = (i: number, n: number, label: string) => {
    s = { ...s, scores: s.scores.map((x, j) => (j === i ? x + n : x)), log: [...s.log, { who: i, n, label }] };
  };
  const toReveal = (msg?: string) => {
    s = { ...s, timer: pcStop(s.timer, now), phase: 'reveal', notice: msg ?? s.notice };
  };

  switch (a.kind) {
    case 'tick':
      if (s.phase === 'study' && pcDone(s.timer, now)) {
        s = { ...s, timer: pcStart(pcMake(s.sec * 1000), now), phase: 'quiz' };
        sounds.push('rewind');
        return done();
      }
      if (s.phase === 'quiz' && pcRunning(s.timer) && pcDone(s.timer, now)) {
        toReveal('Time! Nobody got it.');
        sounds.push('buzz');
        return done();
      }
      return done(false);
    case 'space':
    case 'next':
      if (s.phase === 'ready') {
        s = { ...s, timer: pcStart(s.timer, now), phase: 'study' };
        sounds.push('whoosh');
        return done();
      }
      if ((s.phase === 'study' || s.phase === 'quiz') && a.kind === 'space') {
        s = { ...s, timer: pcStop(s.timer, now), resumeTo: s.phase, phase: 'paused' };
        return done();
      }
      if (s.phase === 'paused') {
        s = { ...s, timer: pcStart(s.timer, now), phase: s.resumeTo ?? 'quiz' };
        return done();
      }
      if (s.phase === 'reveal' && a.kind === 'next') {
        if (s.sudden) {
          if (s.won !== null) {
            s = { ...s, phase: 'done', winner: s.won };
            return done();
          }
          s = load(s, rng);
          return done();
        }
        const idx = s.idx + 1;
        s = { ...s, idx };
        if (idx >= s.types.length) {
          const best = Math.max(...s.scores);
          const lead = s.scores.map((_, i) => i).filter((i) => s.scores[i] === best);
          if (lead.length === 1) {
            s = { ...s, phase: 'done', winner: lead[0]! };
            sounds.push('fanfare');
            return done();
          }
          s = { ...s, sudden: true, lead };
          sounds.push('drumroll');
          s = { ...load(s, rng), notice: 'Tied! Sudden death: first right answer wins the match.' };
          return done();
        }
        s = load(s, rng);
        return done();
      }
      return done(false);
    case 'buzz': {
      const i = a.seat;
      if (i >= s.n || !(s.phase === 'quiz' || (s.phase === 'paused' && s.resumeTo === 'quiz')) || s.locked[i]) return done(false);
      s = { ...s, timer: pcStop(s.timer, now), buzz: i, phase: 'buzz' };
      sounds.push('buzz');
      return done();
    }
    case 'correct': {
      if (s.phase !== 'buzz' || s.buzz === null) return done(false);
      award(s.buzz, s.steal ? v / 2 : v, `${s.steal ? 'steal' : 'right'} · ${MV_TYPES[s.cur.type].title}`);
      s = { ...s, won: s.buzz };
      toReveal();
      sounds.push('correct');
      if (s.sudden) {
        s = { ...s, phase: 'done', winner: s.won };
        sounds.push('fanfare');
      }
      return done();
    }
    case 'wrong': {
      if (s.phase !== 'buzz' || s.buzz === null) return done(false);
      award(s.buzz, -v / 2, s.steal ? 'wrong steal' : 'wrong');
      const locked = s.locked.map((x, j) => (j === s.buzz ? true : x));
      s = { ...s, locked };
      sounds.push('wrong');
      if (locked.every(Boolean)) {
        s = { ...s, buzz: null };
        toReveal('Everyone missed it.');
        return done();
      }
      s = { ...s, steal: true, buzz: null, timer: pcStart(s.timer, now), phase: 'quiz' };
      return done();
    }
  }
}

/** After an undo, a clock that was running comes back paused. */
export function recover(s: MvState, now: number): MvState {
  if (s.phase === 'study' || s.phase === 'quiz') return { ...s, timer: pcStop(s.timer, now), resumeTo: s.phase, phase: 'paused' };
  return { ...s, timer: pcStop(s.timer, now) };
}

export const studying = (s: MvState) => s.phase === 'study' || (s.phase === 'paused' && s.resumeTo === 'study');

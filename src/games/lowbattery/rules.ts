/**
 * Low Battery: Sheikh's original Party Pack phrase game (code/low-battery/game.js), ported rule
 * for rule. A Game Master runs it on one device; 2–6 players call letters out loud.
 *
 * - A phrase hides on a phone screen. Players take turns calling a letter; the Game Master taps it.
 * - In the phrase: +25 / 50 / 75 for each one that lights up, and the same player goes again.
 *   Not in it: one battery bar drains and the turn passes.
 * - Vowels cost 50 / 100 / 150, hit or miss.
 * - Anyone may buzz to solve at any time, even on a rival's turn. Right: 200 / 400 / 600 plus 100 for
 *   every bar left. Wrong: lose half the level value, a bar drains, and that player is locked out of
 *   buzzing until the next letter lights up.
 * - Battery: Apprentice 7 bars, Tactician 6, Grandmaster 5. At 0% the phone dies and nobody scores.
 * - Running out of time on a call drains a bar and passes the turn.
 * - The Game Master may type their own phrase, add a bar of charge, reveal a letter, or skip.
 * Highest score after the last puzzle wins; a tie plays sudden-death puzzles.
 */
import type { Rng } from '../../engine/types';
import { adapt, initialAdaptive, type AdaptiveLevel } from '../adaptive';
import { LB_PHRASES, type LbLevel, type LbPhrase } from './phrases';

export type { LbLevel };
export type LbMode = LbLevel | 'adaptive';
export const LB_CFG: Record<LbLevel, { bars: number; per: number; v: number; label: string }> = {
  medium: { bars: 7, per: 25, v: 200, label: 'Apprentice' },
  challenging: { bars: 6, per: 50, v: 400, label: 'Tactician' },
  hard: { bars: 5, per: 75, v: 600, label: 'Grandmaster' },
};
/** Which banks a level draws from, in order of preference. */
const LEVELS: readonly LbLevel[] = ['medium', 'challenging', 'hard'];
const ORDER: Record<LbLevel, LbLevel[]> = { medium: ['medium', 'challenging', 'hard'], challenging: ['challenging', 'medium', 'hard'], hard: ['hard', 'challenging', 'medium'] };
export const VOWELS = 'AEIOU';
export const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const isLetter = (ch: string) => ch >= 'A' && ch <= 'Z';
export const normPhrase = (p: string) => p.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export type LbPhase = 'ready' | 'play' | 'paused' | 'solve' | 'solved' | 'dead' | 'done';
export type LbSound = 'startup' | 'letter' | 'drain' | 'lowbatt' | 'phonedead' | 'charge' | 'buzz' | 'wrong' | 'lockout' | 'stamp' | 'whoosh' | 'drumroll' | 'chime';

export interface LbTimer {
  total: number;
  left: number;
  /** When it started running (ms), or null while stopped. */
  at: number | null;
}

export interface LbState {
  level: LbLevel;
  adaptive?: AdaptiveLevel;
  rounds: number;
  /** Seconds per letter call. */
  sec: number;
  r: number;
  starter: number;
  sudden: boolean;
  scores: number[];
  log: { who: number; n: number; label: string }[];
  /** Phrase ids used this match. */
  used: string[];
  phase: LbPhase;
  p: string;
  cat: string;
  custom: boolean;
  called: string[];
  missed: string[];
  bars: number;
  turn: number;
  locked: boolean[];
  solver: number | null;
  res: { who: number | null; v?: number; skipped?: boolean } | null;
  lastHit: string | null;
  timer: LbTimer;
  winner: number | null;
  notice: string;
}

export type LbAction =
  | { kind: 'space' }
  | { kind: 'next'; custom?: { p: string; cat?: string } }
  | { kind: 'custom'; p: string; cat?: string }
  | { kind: 'letter'; ch: string }
  | { kind: 'buzz'; seat: number }
  | { kind: 'correct' }
  | { kind: 'wrong' }
  | { kind: 'charge' }
  | { kind: 'hint' }
  | { kind: 'skip' }
  | { kind: 'tick' };

export interface LbCtx {
  rng: Rng;
  now: number;
  /** Player names, for notices. */
  names: string[];
  /** Phrase ids seen in earlier matches on this device: drawn last. */
  seen?: ReadonlySet<string>;
  computerSeats?: readonly number[];
}

export interface LbResult {
  state: LbState;
  ok: boolean;
  sounds: LbSound[];
}

/* ---------- timer (the original Arcade T helpers) ---------- */
const tMake = (ms: number): LbTimer => ({ total: ms, left: ms, at: null });
export const tLeft = (t: LbTimer, now: number) => (t.at !== null ? Math.max(0, t.left - (now - t.at)) : t.left);
const tStart = (t: LbTimer, now: number): LbTimer => (t.at === null ? { ...t, at: now } : t);
const tStop = (t: LbTimer, now: number): LbTimer => (t.at !== null ? { ...t, left: tLeft(t, now), at: null } : t);
export const tRunning = (t: LbTimer) => t.at !== null;

export const cfgOf = (s: Pick<LbState, 'level'>) => LB_CFG[s.level];
export const hiddenCount = (s: Pick<LbState, 'p' | 'called'>) => [...s.p].filter((ch) => isLetter(ch) && !s.called.includes(ch)).length;
export const solveValue = (s: Pick<LbState, 'level' | 'bars'>) => cfgOf(s).v + 100 * s.bars;
export const vowelCost = (s: Pick<LbState, 'level'>) => cfgOf(s).per * 2;
/** House rule: at −100 or below a player may not buy a vowel, only call consonants. */
export const LB_VOWEL_FLOOR = -100;
export const canBuyVowel = (s: Pick<LbState, 'scores'>, seat: number) => (s.scores[seat] ?? 0) > LB_VOWEL_FLOOR;
const after = (s: LbState, i: number) => (i + 1) % s.scores.length;
const falses = (s: LbState) => s.scores.map(() => false);

const phraseKey = (p: string) => normPhrase(p).replace(/[^A-Z0-9]/g, '');
const phraseById = new Map(LB_PHRASES.map((card) => [card.id, card]));

function pick(s: LbState, ctx: LbCtx): LbPhrase {
  const usedCards = s.used.flatMap((id) => phraseById.get(id) ?? []);
  const used = new Set(usedCards.map((card) => phraseKey(card.p)));
  const history = [...(ctx.seen ?? [])].flatMap((id) => phraseById.get(id)?.p ?? []).map(phraseKey);
  const seen = new Set(history);
  const recent = new Set(history.slice(-24));
  const bank = LB_PHRASES.filter((card) => !used.has(phraseKey(card.p)));
  const fresh = bank.filter((card) => !seen.has(phraseKey(card.p)));
  const older = bank.filter((card) => !recent.has(phraseKey(card.p)));
  const available = fresh.length ? fresh : older.length ? older : bank.length ? bank : LB_PHRASES;
  const recentCategories = usedCards.slice(-2).map((card) => card.cat);
  const varied = available.filter((card) => !recentCategories.includes(card.cat));
  const pool = varied.length ? varied : available;
  const levelPool = ORDER[s.level].map((level) => pool.filter((card) => card.lv === level)).find((group) => group.length)!;
  const categories = [...new Set(levelPool.map((card) => card.cat))];
  const category = categories[Math.floor(ctx.rng() * categories.length)]!;
  const phrases = [...new Map(levelPool.filter((card) => card.cat === category).map((card) => [phraseKey(card.p), card])).values()];
  return phrases[Math.floor(ctx.rng() * phrases.length)]!;
}

function newPuzzle(s: LbState, ctx: LbCtx, custom?: { p: string; cat?: string }): LbState {
  if (s.adaptive) s = { ...s, level: LEVELS[s.adaptive.level - 1]! };
  let p: string, cat: string, used = s.used;
  if (custom) {
    p = normPhrase(custom.p);
    cat = custom.cat?.trim() || 'Game Master’s pick';
  } else {
    const c = pick(s, ctx);
    p = normPhrase(c.p);
    cat = c.cat;
    used = [...used, c.id];
  }
  return { ...s, used, p, cat, custom: !!custom, called: [], missed: [], bars: cfgOf(s).bars, turn: s.starter, locked: falses(s), solver: null, res: null, lastHit: null, timer: tMake(s.sec * 1000), phase: 'ready' };
}

export function createState(players: number, opts: { level?: LbMode; rounds?: number; sec?: number }, ctx: LbCtx): LbState {
  if (players < 2 || players > 6) throw new Error('Low Battery needs 2–6 players');
  const adaptive = opts.level === 'adaptive' ? initialAdaptive : undefined;
  const level = opts.level && opts.level !== 'adaptive' && LB_CFG[opts.level] ? opts.level : 'medium';
  const base: LbState = {
    level, adaptive, rounds: opts.rounds ?? 8, sec: opts.sec ?? 15, r: 0, starter: 0, sudden: false,
    scores: Array.from({ length: players }, () => 0), log: [], used: [],
    phase: 'ready', p: '', cat: '', custom: false, called: [], missed: [], bars: LB_CFG[level].bars, turn: 0,
    locked: Array.from({ length: players }, () => false), solver: null, res: null, lastHit: null, timer: tMake((opts.sec ?? 15) * 1000), winner: null, notice: '',
  };
  return newPuzzle(base, ctx);
}

const hasLetters = (p: string) => /[A-Za-z]/.test(normPhrase(p));

/** Applies one Game Master action. ok is false when the action does nothing in this phase. */
export function act(state: LbState, a: LbAction, ctx: LbCtx): LbResult {
  const now = ctx.now;
  const sounds: LbSound[] = [];
  let s: LbState = { ...state, notice: a.kind === 'tick' ? state.notice : '' };
  const name = (i: number) => ctx.names[i] ?? `Player ${i + 1}`;
  const award = (i: number, n: number, label: string) => {
    if (!n) return;
    s = { ...s, scores: s.scores.map((x, j) => (j === i ? x + n : x)), log: [...s.log, { who: i, n, label }] };
  };
  const track = (seat: number, correct: boolean) => {
    if (s.adaptive && !ctx.computerSeats?.includes(seat)) s = { ...s, adaptive: adapt(s.adaptive, correct) };
  };
  const die = () => {
    s = { ...s, timer: tStop(s.timer, now), res: { who: null }, called: ABC.split(''), phase: 'dead' };
    sounds.push('phonedead');
  };
  const drain = (why?: string) => {
    s = { ...s, bars: Math.max(0, s.bars - 1) };
    if (s.bars <= 0) return die();
    sounds.push(s.bars <= 2 ? 'lowbatt' : 'drain');
    if (why) s = { ...s, notice: why };
  };
  const freshTimer = (run: boolean) => {
    const t = tMake(s.sec * 1000);
    s = { ...s, timer: run ? tStart(t, now) : t };
  };
  const live = s.phase === 'play' || s.phase === 'paused';
  const done = (ok = true): LbResult => ({ state: ok ? s : state, ok, sounds: ok ? sounds : [] });

  switch (a.kind) {
    case 'tick': {
      if (s.phase !== 'play' || tLeft(s.timer, now) > 0) return done(false);
      sounds.push('lockout');
      track(s.turn, false);
      drain(`${name(s.turn)} ran out of time.`);
      if (s.phase === 'play') {
        s = { ...s, turn: after(s, s.turn) };
        freshTimer(true);
      }
      return done();
    }
    case 'space':
    case 'next': {
      if (s.phase === 'ready') {
        s = { ...s, timer: tStart(s.timer, now), phase: 'play' };
        sounds.push('startup');
        return done();
      }
      if (s.phase === 'play' && a.kind === 'space') {
        s = { ...s, timer: tStop(s.timer, now), phase: 'paused' };
        return done();
      }
      if (s.phase === 'paused') {
        s = { ...s, timer: tStart(s.timer, now), phase: 'play' };
        return done();
      }
      if ((s.phase === 'solved' || s.phase === 'dead') && a.kind === 'next') {
        const custom = a.custom && a.custom.p.trim() ? a.custom : undefined;
        if (custom && !hasLetters(custom.p)) {
          s = { ...state, notice: 'Your phrase needs letters.' };
          return { state: s, ok: false, sounds: [] };
        }
        if (s.sudden || s.r + 1 >= s.rounds) {
          const best = Math.max(...s.scores);
          const top = s.scores.flatMap((v, i) => (v === best ? [i] : []));
          if (top.length === 1) {
            s = { ...s, phase: 'done', winner: top[0]! };
            return done();
          }
          s = { ...s, sudden: true, notice: 'Tied! Sudden-death puzzle.' };
          sounds.push('drumroll');
        }
        const notice = s.notice;
        s = newPuzzle({ ...s, r: s.r + 1, starter: after(s, s.starter) }, ctx, custom);
        s = { ...s, notice };
        return done();
      }
      return done(false);
    }
    case 'custom': {
      if (s.phase !== 'ready') return done(false);
      if (!a.p.trim() || !hasLetters(a.p)) return { state: { ...state, notice: 'Type a phrase with letters first.' }, ok: false, sounds: [] };
      s = newPuzzle(s, ctx, { p: a.p.trim(), cat: a.cat });
      s = { ...s, notice: 'Your phrase is loaded. Tap Power on to start.' };
      sounds.push('stamp');
      return done();
    }
    case 'letter': {
      if (!live) return done(false);
      const ch = String(a.ch).toUpperCase();
      if (!isLetter(ch) || ch.length !== 1) return done(false);
      if (s.called.includes(ch)) return { state: { ...state, notice: `${ch} was already called.` }, ok: false, sounds: [] };
      const i = s.turn;
      if (VOWELS.includes(ch) && !canBuyVowel(s, i)) return { state: { ...state, notice: 'At −100 or below you can’t buy a vowel. Call a consonant.' }, ok: false, sounds: [] };
      s = { ...s, called: [...s.called, ch] };
      const n = [...s.p].filter((c) => c === ch).length;
      if (VOWELS.includes(ch)) award(i, -vowelCost(s), `bought vowel ${ch}`);
      track(i, n > 0);
      if (n) {
        award(i, n * cfgOf(s).per, `${n}× ${ch}`);
        s = { ...s, lastHit: ch, locked: falses(s) };
        sounds.push('letter');
        if (!hiddenCount(s)) {
          s = { ...s, notice: 'Every letter is lit. Say the phrase to take the solve.', solver: i, timer: tStop(s.timer, now), phase: 'solve' };
          return done();
        }
        freshTimer(s.phase === 'play');
      } else {
        s = { ...s, missed: [...s.missed, ch] };
        drain(`No ${ch}.`);
        if (s.phase === 'dead') return done();
        s = { ...s, turn: after(s, s.turn) };
        freshTimer(s.phase === 'play');
      }
      return done();
    }
    case 'buzz': {
      if (!live || s.locked[a.seat] || a.seat < 0 || a.seat >= s.scores.length) return done(false);
      s = { ...s, timer: tStop(s.timer, now), solver: a.seat, phase: 'solve' };
      sounds.push('buzz');
      return done();
    }
    case 'correct': {
      if (s.phase !== 'solve' || s.solver === null) return done(false);
      const who = s.solver;
      const v = solveValue(s);
      award(who, v, `solved ${s.cat}`);
      track(who, true);
      s = { ...s, timer: tStop(s.timer, now), res: { who, v }, called: ABC.split(''), phase: 'solved' };
      sounds.push('chime');
      return done();
    }
    case 'wrong': {
      if (s.phase !== 'solve' || s.solver === null) return done(false);
      const i = s.solver;
      award(i, -cfgOf(s).v / 2, 'wrong solve');
      track(i, false);
      sounds.push('wrong');
      s = { ...s, locked: s.locked.map((l, j) => l || j === i), solver: null };
      drain(`${name(i)} is locked out until the next letter lights up.`);
      if (s.phase === 'dead') return done();
      if (!hiddenCount(s)) {
        die();
        return done();
      }
      if (s.locked.every(Boolean)) s = { ...s, locked: falses(s) };
      if (s.turn === i) s = { ...s, turn: after(s, i) };
      s = { ...s, phase: 'play' };
      freshTimer(true);
      return done();
    }
    case 'charge': {
      if (!(live || s.phase === 'ready')) return done(false);
      s = { ...s, bars: Math.min(cfgOf(s).bars + 2, s.bars + 1), notice: 'The Game Master plugged in the charger: +1 bar.' };
      sounds.push('charge');
      return done();
    }
    case 'hint': {
      if (!live) return done(false);
      const open = [...new Set([...s.p].filter((c) => isLetter(c) && !s.called.includes(c)))];
      const consonants = open.filter((c) => !VOWELS.includes(c));
      const pool = consonants.length ? consonants : open;
      if (!pool.length) return done(false);
      const ch = pool[Math.floor(ctx.rng() * pool.length)]!;
      s = { ...s, called: [...s.called, ch], lastHit: ch, notice: `Hint from the Game Master: ${ch} (no points).` };
      sounds.push('letter');
      if (!hiddenCount(s)) s = { ...s, solver: s.turn, timer: tStop(s.timer, now), phase: 'solve' };
      return done();
    }
    case 'skip': {
      if (!(live || s.phase === 'ready')) return done(false);
      s = { ...s, timer: tStop(s.timer, now), res: { who: null, skipped: true }, called: ABC.split(''), phase: 'dead' };
      sounds.push('whoosh');
      return done();
    }
  }
}

/** After an undo: a running clock comes back paused, as in the original. */
export function recover(s: LbState, now: number): LbState {
  const timer = tStop(s.timer, now);
  return { ...s, timer, phase: s.phase === 'play' ? 'paused' : s.phase };
}

/** Who the scoreboard points at: the solver while solving, otherwise whoever is calling. */
export const hotSeat = (s: LbState): number | null => (s.phase === 'solve' ? s.solver : s.phase === 'play' || s.phase === 'paused' ? s.turn : null);
export function seatTag(s: LbState, i: number): string {
  if (s.phase === 'solve' && s.solver === i) return 'Solving!';
  if (s.locked[i] && /^(play|paused|solve)$/.test(s.phase)) return 'Locked out';
  if ((s.phase === 'play' || s.phase === 'paused') && s.turn === i) return 'Calling';
  return '';
}

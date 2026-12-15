/**
 * Grammar & Spelling: Sheikh's original red-pen buzzer battle (code/grammar-spelling, which runs the
 * Tug-of-War engine in its points mode), ported rule for rule. A Game Master runs it on one device;
 * 2 or 3 players buzz and answer out loud.
 *
 * - A sentence, paragraph or word appears. Buzz and fix it. Apprentice 200, Tactician 400, Grandmaster 600.
 * - Wrong: lose half and you are locked out. The others get a steal for half; a wrong steal loses half.
 * - Fix the paragraph: a partial answer scores per mistake found (the question ends there).
 * - Matched levels (the original's age-matched mode, without ages): questions rotate between players at
 *   each one's level, and that player gets a head start before the other buzzers go live.
 * - Double Down: declared before a question shows, once per match; that question counts double,
 *   right or wrong. The last question is the Red Pen Finale, worth double.
 * - Ties at the top go to sudden death: first right answer wins.
 */
import type { Rng } from '../../engine/types';
import { adapt, initialAdaptive, type AdaptiveLevel } from '../adaptive';
import { shuffle } from '../../engine/rng';
import { pcDone, pcLeft, pcMake, pcRunning, pcStart, pcStop, type PauseClock } from '../../engine/pauseClock';
import { GS_QUESTIONS, type GsQuestion, type GsType } from './questions';

export const GS_TYPES: { id: GsType; title: string; icon: string }[] = [
  { id: 'fixit', title: 'Grammar Fix', icon: '📝' },
  { id: 'colloc', title: 'Finish the Phrase', icon: '🧷' },
  { id: 'spot', title: 'Spot the Mistake', icon: '🔎' },
  { id: 'spell', title: 'Fix the Spelling', icon: '✏️' },
];
export const GS_LV: Record<number, string> = { 1: 'Apprentice', 2: 'Tactician', 3: 'Grandmaster' };
export type GsLevelMode = 'matched' | '1' | '2' | '3' | 'climb' | 'adaptive';
export type GsPhase = 'ready' | 'live' | 'paused' | 'answer' | 'steal' | 'result' | 'done';
export type GsSound = 'reveal' | 'buzz' | 'correct' | 'wrong' | 'cash' | 'fanfare' | 'lockout' | 'drumroll' | 'level';

const byId = new Map(GS_QUESTIONS.map((q) => [q.id, q]));
const norm = (a: string) => a.toLowerCase().replace(/[^a-z0-9]/g, '');
export const half = (v: number) => Math.round(v / 2 / 50) * 50;

export interface GsState {
  n: number;
  cap: number;
  /** Seconds to buzz, head start, seconds to answer (0 = off), steal window. */
  shot: number;
  hs: number;
  ans: number;
  stealSec: number;
  mode: GsLevelMode;
  adaptive?: AdaptiveLevel;
  types: GsType[];
  /** Each player's own level, for matched levels. */
  sideLvl: number[];
  rot: number;
  scores: number[];
  log: { who: number; n: number; label: string }[];
  power: number[];
  powerNow: boolean[];
  q: number;
  typeQ: GsType[];
  usedAns: string[];
  sudden: boolean;
  lead: number[] | null;
  card: string;
  aim: number | null;
  final: boolean;
  phase: GsPhase;
  buzzer: number | null;
  stealing: boolean;
  locked: boolean[];
  result: { who: number | null; text: string } | null;
  hsDone: boolean;
  timer: PauseClock;
  steal: PauseClock;
  atimer: PauseClock;
  winner: number | null;
  notice: string;
}

export type GsAction =
  | { kind: 'power' | 'unpower' | 'buzz'; seat: number }
  | { kind: 'space' | 'next' | 'correct' | 'giveup' | 'skip' | 'tick' }
  | { kind: 'wrong'; auto?: boolean }
  | { kind: 'partial'; found: number }
  | { kind: 'setLevel'; seat: number; lvl: number };

export interface GsCtx {
  rng: Rng;
  now: number;
  names?: string[];
  computerSeats?: readonly number[];
}
export interface GsResult {
  state: GsState;
  ok: boolean;
  sounds: GsSound[];
}

export const cardOf = (s: Pick<GsState, 'card'>): GsQuestion => byId.get(s.card)!;
export const val = (s: Pick<GsState, 'card' | 'final'>) => cardOf(s).lvl * 200 * (s.final ? 2 : 1);
const ids = (s: GsState) => Array.from({ length: s.n }, (_, i) => i);
export const eligible = (s: GsState) => ids(s).filter((i) => !s.locked[i] && (!s.lead || s.lead.includes(i)));
export const inHead = (s: GsState, now: number) => s.aim !== null && s.hs > 0 && s.timer.total - pcLeft(s.timer, now) < s.hs * 1000;
/** Points for a partial paragraph answer that found k of the mistakes. */
export const partialValue = (s: GsState, k: number, seat: number) => {
  const c = cardOf(s);
  const base = s.stealing ? half(val(s)) : val(s);
  return Math.round((base * k) / (c.fixes?.length ?? 1) / 50) * 50 * (s.powerNow[seat] ? 2 : 1);
};

function pickLevel(s: GsState): { lvl: number; aim: number | null; rot: number } {
  if (s.mode === 'matched') {
    const lv = s.sideLvl;
    if (lv.every((v) => v === lv[0])) return { lvl: lv[0]!, aim: null, rot: s.rot };
    const aim = s.rot % s.n;
    return { lvl: lv[aim]!, aim, rot: s.rot + 1 };
  }
  if (s.mode === 'adaptive') return { lvl: s.adaptive?.level ?? 1, aim: null, rot: s.rot };
  if (s.mode === 'climb') {
    const f = s.q / Math.max(1, s.cap);
    return { lvl: f < 1 / 3 ? 1 : f < 2 / 3 ? 2 : 3, aim: null, rot: s.rot };
  }
  return { lvl: Number(s.mode) || 2, aim: null, rot: s.rot };
}

/** The original draw: rotate through the chosen types, at the level (or one either side), never an answer twice. */
function drawCard(s: GsState, lvl: number, rng: Rng): { q: GsQuestion; typeQ: GsType[] } {
  let typeQ = [...s.typeQ];
  const ok = (x: GsQuestion, t: GsType, L: number) => x.t === t && x.lvl === L && !s.usedAns.includes(norm(x.a));
  for (let tries = 0; tries < s.types.length * 2; tries++) {
    if (!typeQ.length) typeQ = shuffle([...s.types], rng);
    const t = typeQ.shift()!;
    for (const L of [lvl, lvl - 1, lvl + 1].filter((v) => v >= 1 && v <= 3)) {
      const pool = GS_QUESTIONS.filter((x) => ok(x, t, L));
      if (pool.length) return { q: pool[Math.floor(rng() * pool.length)]!, typeQ };
    }
  }
  const any = GS_QUESTIONS.filter((x) => s.types.includes(x.t));
  return { q: any[Math.floor(rng() * any.length)]!, typeQ };
}

function load(s: GsState, rng: Rng): GsState {
  const L = pickLevel(s);
  const aim = s.lead ? null : L.aim;
  const { q, typeQ } = drawCard(s, L.lvl, rng);
  const nq = s.q + 1;
  return {
    ...s,
    rot: L.rot,
    typeQ,
    usedAns: [...s.usedAns, norm(q.a)],
    card: q.id,
    aim,
    buzzer: null,
    stealing: false,
    result: null,
    locked: s.scores.map(() => false),
    powerNow: s.scores.map(() => false),
    timer: pcMake(s.shot * 1000),
    steal: pcMake(s.stealSec * 1000),
    atimer: pcMake(Math.max(1, s.ans) * 1000),
    q: nq,
    final: !s.sudden && nq === s.cap && s.cap > 3,
    phase: 'ready',
    hsDone: false,
  };
}

export function createState(
  n: number,
  opts: { cap?: number; shot?: number; hs?: number; ans?: number; stealSec?: number; power?: number; mode?: GsLevelMode; types?: GsType[]; levels?: number[] },
  ctx: GsCtx,
): GsState {
  const players = Math.max(2, Math.min(3, n));
  const types = opts.types?.length ? opts.types : GS_TYPES.map((t) => t.id);
  const base: GsState = {
    n: players,
    cap: opts.cap ?? 16,
    shot: opts.shot ?? 25,
    hs: opts.hs ?? 3,
    ans: opts.ans ?? 15,
    stealSec: opts.stealSec ?? 10,
    mode: opts.mode ?? 'matched',
    adaptive: opts.mode === 'adaptive' ? initialAdaptive : undefined,
    types,
    sideLvl: Array.from({ length: players }, (_, i) => opts.levels?.[i] ?? 3),
    rot: Math.floor(ctx.rng() * players),
    scores: Array(players).fill(0),
    log: [],
    power: Array(players).fill(opts.power ?? 1),
    powerNow: Array(players).fill(false),
    q: 0,
    typeQ: [],
    usedAns: [],
    sudden: false,
    lead: null,
    card: GS_QUESTIONS[0]!.id,
    aim: null,
    final: false,
    phase: 'ready',
    buzzer: null,
    stealing: false,
    locked: Array(players).fill(false),
    result: null,
    hsDone: false,
    timer: pcMake(1),
    steal: pcMake(1),
    atimer: pcMake(1),
    winner: null,
    notice: '',
  };
  return load(base, ctx.rng);
}

export function act(state: GsState, a: GsAction, ctx: GsCtx): GsResult {
  const { now, rng } = ctx;
  let s: GsState = { ...state, notice: a.kind === 'tick' ? state.notice : '' };
  const sounds: GsSound[] = [];
  const done = (ok = true): GsResult => ({ state: ok ? s : state, ok, sounds: ok ? sounds : [] });
  const nm = (i: number) => ctx.names?.[i] ?? `Player ${i + 1}`;
  const c = cardOf(s);

  const track = (seat: number, correct: boolean) => {
    if (s.adaptive && !ctx.computerSeats?.includes(seat)) s = { ...s, adaptive: adapt(s.adaptive, correct) };
  };
  const award = (i: number, n: number, label: string) => {
    s = { ...s, scores: s.scores.map((v, j) => (j === i ? v + n : v)), log: [...s.log, { who: i, n, label }] };
  };
  const settle = (who: number | null, text: string) => {
    s = { ...s, timer: pcStop(s.timer, now), steal: pcStop(s.steal, now), atimer: pcStop(s.atimer, now), result: { who, text }, phase: 'result' };
  };
  /** Right (+1) or wrong (-1) for player i, in the points mode. */
  const pull = (i: number, dir: 1 | -1, label: string) => {
    const v = val(s);
    const n = (dir > 0 ? (s.stealing ? half(v) : v) : -half(v)) * (s.powerNow[i] ? 2 : 1);
    award(i, n, (s.powerNow[i] ? 'double down · ' : '') + label);
    if (s.sudden && dir > 0) s = { ...s, winner: i };
  };
  const afterMiss = () => {
    if (s.winner !== null) return settle(null, 'Sudden death decided.');
    if (eligible(s).length) {
      s = { ...s, stealing: true, buzzer: null, steal: pcStart(pcMake(s.stealSec * 1000), now), phase: 'steal' };
      return;
    }
    settle(null, 'Nobody got it.');
  };

  switch (a.kind) {
    case 'tick': {
      if (s.phase === 'live' && pcRunning(s.timer)) {
        if (s.aim !== null && s.hs > 0 && !s.hsDone && !inHead(s, now)) {
          s = { ...s, hsDone: true };
          sounds.push('level');
          return done();
        }
        if (pcDone(s.timer, now)) {
          sounds.push('lockout');
          settle(null, "Time's up. Nobody buzzed.");
          return done();
        }
      }
      if (s.phase === 'steal' && pcRunning(s.steal) && pcDone(s.steal, now)) {
        sounds.push('lockout');
        settle(null, 'No steal.');
        return done();
      }
      if (s.phase === 'answer' && s.ans > 0 && pcRunning(s.atimer) && pcDone(s.atimer, now)) {
        const r = act(s, { kind: 'wrong', auto: true }, ctx);
        return { ...r, state: { ...r.state, notice: 'Out of time to answer: counted as wrong.' } };
      }
      return done(false);
    }
    case 'setLevel': {
      // Matched levels are set before the first question shows; the card is redrawn for the new levels.
      if (s.mode !== 'matched' || s.q !== 1 || s.phase !== 'ready' || a.seat >= s.n || a.lvl < 1 || a.lvl > 3) return done(false);
      const back: GsState = { ...s, sideLvl: s.sideLvl.map((v, j) => (j === a.seat ? a.lvl : v)), q: 0, usedAns: [], rot: s.aim !== null ? s.rot - 1 : s.rot, power: s.power.map((p, j) => p + (s.powerNow[j] ? 1 : 0)) };
      s = load(back, rng);
      return done();
    }
    case 'power': {
      const i = a.seat;
      if (s.phase !== 'ready' || s.powerNow[i] || (s.power[i] ?? 0) <= 0 || s.lead) return done(false);
      s = { ...s, powerNow: s.powerNow.map((v, j) => (j === i ? true : v)), power: s.power.map((v, j) => (j === i ? v - 1 : v)) };
      sounds.push('cash');
      return done();
    }
    case 'unpower': {
      const i = a.seat;
      if (s.phase !== 'ready' || !s.powerNow[i]) return done(false);
      s = { ...s, powerNow: s.powerNow.map((v, j) => (j === i ? false : v)), power: s.power.map((v, j) => (j === i ? v + 1 : v)) };
      return done();
    }
    case 'space':
    case 'next': {
      if (s.phase === 'ready') {
        s = { ...s, hsDone: false, timer: pcStart(s.timer, now), phase: 'live' };
        sounds.push('reveal');
        return done();
      }
      if (s.phase === 'live' && a.kind === 'space') {
        s = { ...s, timer: pcStop(s.timer, now), phase: 'paused' };
        return done();
      }
      if (s.phase === 'paused') {
        s = { ...s, timer: pcStart(s.timer, now), phase: 'live' };
        return done();
      }
      if (s.phase === 'steal' && a.kind === 'space') {
        s = { ...s, steal: pcRunning(s.steal) ? pcStop(s.steal, now) : pcStart(s.steal, now) };
        return done();
      }
      if (s.phase === 'answer' && a.kind === 'space' && s.ans > 0) {
        s = { ...s, atimer: pcRunning(s.atimer) ? pcStop(s.atimer, now) : pcStart(s.atimer, now) };
        return done();
      }
      if (s.phase === 'result') {
        if (s.winner !== null) {
          s = { ...s, phase: 'done' };
          sounds.push('fanfare');
          return done();
        }
        if (!s.sudden && s.q >= s.cap) {
          const best = Math.max(...s.scores);
          const lead = ids(s).filter((i) => s.scores[i] === best);
          if (lead.length === 1) {
            s = { ...s, phase: 'done', winner: lead[0]! };
            sounds.push('fanfare');
            return done();
          }
          s = { ...s, sudden: true, lead };
          sounds.push('drumroll');
          s = load(s, rng);
          s = { ...s, notice: 'Tied at the top! Sudden death: first right answer wins.' };
          return done();
        }
        s = load(s, rng);
        return done();
      }
      return done(false);
    }
    case 'buzz': {
      const i = a.seat;
      if (i >= s.n) return done(false);
      if (!eligible(s).includes(i)) {
        if (/^(live|paused|steal)$/.test(s.phase)) s = { ...s, notice: `${nm(i)} is locked out of this one.` };
        return { state: s, ok: false, sounds: [] };
      }
      if (s.phase === 'live' || s.phase === 'paused') {
        if (s.phase === 'live' && inHead(s, now) && i !== s.aim) {
          s = { ...s, notice: `${nm(i)} buzzed during ${nm(s.aim!)}'s head start. Not counted: wait for the GO.` };
          return { state: s, ok: false, sounds: [] };
        }
        s = { ...s, timer: pcStop(s.timer, now) };
      } else if (s.phase === 'steal') s = { ...s, steal: pcStop(s.steal, now) };
      else return done(false);
      s = { ...s, buzzer: i, phase: 'answer', atimer: s.ans > 0 ? pcStart(pcMake(s.ans * 1000), now) : s.atimer };
      sounds.push('buzz');
      return done();
    }
    case 'correct': {
      if (s.phase !== 'answer' || s.buzzer === null) return done(false);
      const i = s.buzzer;
      s = { ...s, atimer: pcStop(s.atimer, now) };
      track(i, true);
      pull(i, 1, (s.stealing ? 'steal · ' : '') + c.a);
      sounds.push(s.winner === i ? 'fanfare' : s.stealing ? 'cash' : 'correct');
      settle(i, s.stealing ? 'steals it!' : 'got it!');
      return done();
    }
    case 'wrong': {
      if (s.phase !== 'answer' || s.buzzer === null) return done(false);
      const i = s.buzzer;
      s = { ...s, atimer: pcStop(s.atimer, now) };
      track(i, false);
      if (!s.sudden) pull(i, -1, s.stealing ? 'wrong steal' : 'wrong answer' + (a.auto ? ' (time)' : ''));
      sounds.push('wrong');
      s = { ...s, locked: s.locked.map((v, j) => (j === i ? true : v)), buzzer: null };
      afterMiss();
      return done();
    }
    case 'partial': {
      if (s.phase !== 'answer' || s.buzzer === null || !c.fixes) return done(false);
      const i = s.buzzer;
      const k = Math.max(1, Math.min(c.fixes.length - 1, Math.floor(a.found)));
      const n = partialValue(s, k, i);
      s = { ...s, atimer: pcStop(s.atimer, now) };
      award(i, n, `found ${k} of ${c.fixes.length}${s.powerNow[i] ? ' · double down' : ''}`);
      sounds.push('correct');
      settle(i, `found ${k} of ${c.fixes.length}`);
      return done();
    }
    case 'giveup': {
      if (!/^(live|paused|steal)$/.test(s.phase)) return done(false);
      settle(null, 'Answer revealed. Nobody scores.');
      return done();
    }
    case 'skip': {
      if (s.phase !== 'ready') return done(false);
      const back: GsState = {
        ...s,
        rot: s.mode === 'matched' && s.aim !== null ? s.rot - 1 : s.rot,
        q: s.q - 1,
        usedAns: s.usedAns.slice(0, -1),
        power: s.power.map((p, j) => p + (s.powerNow[j] ? 1 : 0)),
      };
      s = { ...load(back, rng), notice: 'Swapped for a new question.' };
      return done();
    }
  }
}

/** After an undo, a clock that was running comes back paused. */
export function recover(s: GsState, now: number): GsState {
  const r = { ...s, timer: pcStop(s.timer, now), steal: pcStop(s.steal, now), atimer: pcStop(s.atimer, now) };
  return r.phase === 'live' ? { ...r, phase: 'paused' } : r;
}

export function hotSeat(s: GsState): number | null {
  if (s.phase === 'answer') return s.buzzer;
  if (s.phase === 'result') return s.result?.who ?? null;
  return null;
}

export function seatTag(s: GsState, i: number, now: number): string {
  if (s.phase === 'answer' && s.buzzer === i) return s.stealing ? 'Stealing' : 'Answering';
  if (s.powerNow[i]) return '2× Double Down';
  if (s.lead && s.lead.includes(i)) return 'Sudden death';
  if (s.aim === i && /^(ready|live|paused)$/.test(s.phase) && (s.phase !== 'live' || inHead(s, now))) return 'Head start';
  if (s.locked[i] && /^(live|paused|steal|answer)$/.test(s.phase)) return 'Locked out';
  return '';
}

export const clockOf = (s: GsState): PauseClock | null =>
  s.phase === 'live' || s.phase === 'paused' ? s.timer : s.phase === 'steal' ? s.steal : s.phase === 'answer' && s.ans > 0 ? s.atimer : null;
export { pcLeft, pcRunning };

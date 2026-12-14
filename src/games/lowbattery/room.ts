/**
 * Low Battery in a room: the computer is the Game Master. Every player is on their own device.
 *
 * The scoring engine is the one-device engine (rules.ts) unchanged; this module only replaces the
 * Game Master's hands:
 * - The server clock powers the phone on, times each letter call (a run-out drains a bar and passes
 *   the turn), gives a solver 30 seconds to type, and moves to the next phrase after the reveal.
 * - The player whose turn it is taps a letter. Anyone not locked out may buzz at any time and type
 *   the whole phrase; the server judges it (letters only, a small typo forgiven on long phrases).
 * - The phrase never leaves the server until it is solved or the phone dies.
 * The Game Master's own tools (own phrase, +1 bar, hint, skip, undo) are not part of remote play.
 */
import type { GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { editDistance } from '../answers';
import { ABC, VOWELS, act, canBuyVowel, createState, isLetter, normPhrase, type LbAction, type LbMode, type LbState } from './rules';

import { LB_PHRASES } from './phrases';

export const LBR_READY_MS = 4000;
export const LBR_SOLVE_MS = 30_000;
export const LBR_REVEAL_MS = 5000;

export interface LbRoomOptions {
  level?: LbMode;
  rounds?: number;
  names?: string[];
  computerSeats?: number[];
  seen?: string[];
  seconds?: number;
}
export interface LbRoomState {
  g: LbState;
  names: string[];
  computerSeats?: number[];
  seen?: string[];
  /** The last solve attempt, for the screens. */
  tried: { seat: Seat; text: string; ok: boolean } | null;
  result: GameStatus;
}
export type LbRoomMove = { kind: 'letter'; ch: string } | { kind: 'buzz' } | { kind: 'solve'; text: string };

const letters = (p: string) => normPhrase(p).replace(/[^A-Z]/g, '');
/** The whole phrase, letters only; one slip forgiven every 12 letters. */
export function isSolve(phrase: string, text: string): boolean {
  const a = letters(phrase);
  const g = letters(text);
  if (!g) return false;
  return g === a || editDistance(g, a) <= Math.floor(a.length / 12);
}

const ctxOf = (s: LbRoomState, rng: Rng) => ({ rng, now: 0, names: s.names, seen: s.seen ? new Set(s.seen) : undefined, computerSeats: s.computerSeats });

function step(s: LbRoomState, a: LbAction, rng: Rng, events: GameEvent[]): LbRoomState {
  const r = act(s.g, a, ctxOf(s, rng));
  if (!r.ok) throw new Error(r.state.notice || 'Not now.');
  for (const sound of r.sounds) events.push({ kind: sound });
  const g = r.state;
  const result: GameStatus = g.phase === 'done' && g.winner !== null ? { kind: 'won', winners: [g.winner] } : { kind: 'playing' };
  if (result.kind === 'won') events.push({ kind: 'win', winners: result.winners });
  return { ...s, g, result };
}

export function setupRoom(players: number, o: LbRoomOptions, rng: Rng): LbRoomState {
  const names = Array.from({ length: players }, (_, i) => o.names?.[i] ?? `Player ${i + 1}`);
  const g = createState(players, { level: o.level, rounds: o.rounds, sec: o.seconds ?? 15 }, { rng, now: 0, names, seen: new Set(o.seen) });
  return { g, names, computerSeats: o.computerSeats, seen: o.seen, tried: null, result: { kind: 'playing' } };
}

const live = (s: LbRoomState) => s.g.phase === 'play';

export function canMove(s: LbRoomState, seat: Seat): boolean {
  if (s.result.kind !== 'playing') return false;
  if (s.g.phase === 'solve') return s.g.solver === seat;
  return live(s) && (s.g.turn === seat || !s.g.locked[seat]);
}

export function applyMove(state: LbRoomState, seat: Seat, move: LbRoomMove, rng: Rng): Transition<LbRoomState> {
  if (!canMove(state, seat)) throw new Error('Not now.');
  const events: GameEvent[] = [];
  let s: LbRoomState = { ...state };
  switch (move?.kind) {
    case 'letter': {
      if (!live(s) || s.g.turn !== seat) throw new Error('Wait for your turn to call a letter.');
      const ch = String(move.ch ?? '').toUpperCase();
      if (ch.length !== 1 || !isLetter(ch)) throw new Error('Pick a letter.');
      s = step(s, { kind: 'letter', ch }, rng, events);
      break;
    }
    case 'buzz':
      if (!live(s) || s.g.locked[seat]) throw new Error('You are locked out until the next letter lights up.');
      s = { ...step(s, { kind: 'buzz', seat }, rng, events), tried: null };
      break;
    case 'solve': {
      if (s.g.phase !== 'solve' || s.g.solver !== seat) throw new Error('Buzz first.');
      const text = String(move.text ?? '').slice(0, 90);
      const ok = isSolve(s.g.p, text);
      s = { ...step(s, { kind: ok ? 'correct' : 'wrong' }, rng, events), tried: { seat, text, ok } };
      break;
    }
    default:
      throw new Error('Unknown move.');
  }
  return { state: s, events };
}

/** The clock is the Game Master. */
export function onTimeout(state: LbRoomState): Transition<LbRoomState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  const g = state.g;
  const rng = Math.random; // the server's own random source
  switch (g.phase) {
    case 'ready':
      return { state: step(state, { kind: 'space' }, rng, events), events };
    case 'play':
      // A run-out drains a bar and passes the turn.
      return { state: step({ ...state, g: { ...g, timer: { ...g.timer, left: 0, at: null } } }, { kind: 'tick' }, rng, events), events };
    case 'solve':
      return { state: { ...step(state, { kind: 'wrong' }, rng, events), tried: { seat: g.solver!, text: '', ok: false } }, events };
    case 'solved':
    case 'dead':
      return next(state);
    default:
      return { state, events };
  }
}

/** After the reveal, the next phrase. */
function next(state: LbRoomState, rng: Rng = Math.random): Transition<LbRoomState> {
  const events: GameEvent[] = [];
  return { state: { ...step(state, { kind: 'next' }, rng, events), tried: null }, events };
}

export const turnKey = (s: LbRoomState) => `${s.g.r}:${s.g.phase}:${s.g.called.length}:${s.g.turn}:${s.g.bars}:${s.g.solver}`;

export function turnMs(s: LbRoomState): number {
  switch (s.g.phase) {
    case 'ready':
      return LBR_READY_MS;
    case 'play':
      return s.g.sec * 1000;
    case 'solve':
      return s.g.sec === 86_400 ? s.g.sec * 1000 : LBR_SOLVE_MS;
    default:
      return LBR_REVEAL_MS;
  }
}

export function currentSeat(s: LbRoomState): Seat | null {
  if (s.result.kind !== 'playing') return null;
  if (s.g.phase === 'solve') return s.g.solver;
  if (s.g.phase === 'play' || !s.computerSeats?.includes(s.g.turn)) return s.g.turn;
  const human = s.names.findIndex((_, seat) => !s.computerSeats?.includes(seat));
  return human < 0 ? null : human;
}

/** What a seat may see: unlit letters stay on the server until the phrase is over. */
export function redactLowBattery(s: LbRoomState): LbRoomState {
  const open = s.g.phase === 'solved' || s.g.phase === 'dead' || s.g.phase === 'done';
  const p = open ? s.g.p : redactPhrase(s.g);
  const { seen: _seen, ...view } = s;
  return { ...view, g: { ...s.g, p, used: [], log: [] } };
}

/** Match only the public category, lit letters and known misses. */
function botCandidates(g: LbState, pattern: string): string[] {
  const cards = LB_PHRASES.filter((card) => card.cat === g.cat).map((card) => normPhrase(card.p));
  return [...new Set(cards.filter((phrase) =>
    phrase.length === pattern.length && [...phrase].every((ch, i) =>
      pattern[i] === '_' ? isLetter(ch) && !g.called.includes(ch) : ch === pattern[i],
    ),
  ))];
}

function redactPhrase(g: LbState): string {
  return [...g.p].map((ch) => isLetter(ch) && !g.called.includes(ch) ? '_' : ch).join('');
}

function chooseComputer(s: LbRoomState, seat: Seat, rng: Rng): LbRoomMove {
  const g = s.g;
  const pattern = redactPhrase(g);
  const candidates = botCandidates(g, pattern);
  const lit = [...pattern].filter(isLetter).length;
  const total = lit + [...pattern].filter((ch) => ch === '_').length;
  const vet = !g.adaptive && g.level === 'hard';
  const skill = g.adaptive?.level ?? (vet ? 3 : 2);
  if (g.phase === 'solve') {
    const limit = skill === 3 ? 1 : skill === 2 ? 0.83 : 0.7;
    const guess = lit === total || rng() < limit ? candidates[Math.floor(rng() * candidates.length)] : undefined;
    return { kind: 'solve', text: guess ?? '' };
  }
  const legal = [...ABC].filter((ch) => !g.called.includes(ch) && (!VOWELS.includes(ch) || canBuyVowel(g, seat)));
  if (!g.locked[seat] && (lit / total >= 0.84 || (candidates.length > 0 && candidates.length <= skill - 1 && lit / total >= (skill === 3 ? 0.43 : 0.61)))) return { kind: 'buzz' };
  const frequency = 'RSTLNDCHMPBGFYWVKXJQZAEIOU';
  const ranked = legal.map((ch) => ({
    ch,
    weight: candidates.filter((phrase) => phrase.includes(ch)).length / Math.max(1, candidates.length) * skill
      + (26 - frequency.indexOf(ch)) / 26 - (VOWELS.includes(ch) ? 0.4 : 0),
  })).sort((a, b) => b.weight - a.weight);
  return !ranked.length ? { kind: 'buzz' } : { kind: 'letter', ch: ranked[Math.floor(rng() * Math.min(ranked.length, 4 - skill))]!.ch };
}

export const lowBatteryRoomRules: GameRules<LbRoomState, LbRoomMove, LbRoomOptions> = {
  id: 'lowbattery',
  minPlayers: 2,
  maxPlayers: 6,
  setup: (players, options, rng) => setupRoom(players, options ?? {}, rng),
  currentSeat,
  canMove,
  turnKey,
  turnMs,
  legalMoves: (s, seat) => {
    if (!canMove(s, seat)) return [];
    if (s.g.phase === 'solve') return [{ kind: 'solve', text: '' }];
    if (s.g.turn !== seat) return [{ kind: 'buzz' }];
    return [...ABC].filter((ch) => !s.g.called.includes(ch) && (!VOWELS.includes(ch) || canBuyVowel(s.g, seat))).map((ch) => ({ kind: 'letter', ch }));
  },
  applyMove: (s, seat, move, rng) => applyMove(s, seat, move, rng),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  computerDelayMs: (s) => s.g.phase === 'solve' ? 2300 : s.g.adaptive?.level === 3 || s.g.level === 'hard' ? 1050 : 1650,
  chooseMove: (s, seat, _level, rng) => chooseComputer(s, seat, rng),
};

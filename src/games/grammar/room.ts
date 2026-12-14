/**
 * Grammar & Spelling in a room: the computer is the Game Master. Every player is on their own device.
 *
 * Scoring is the one-device engine (rules.ts) unchanged; this module replaces the Game Master's hands:
 * - The server clock reveals each question, runs the head start, the buzz window, the answer time and
 *   the steal window, and moves on after the result.
 * - Players buzz, then answer on their phone: type the corrected sentence (or tap "It's right"), tap
 *   each wrong word in a paragraph and type its fix, type a spelling, or tap a choice. judge.ts decides.
 * - Before a question shows, each player may Double Down; in matched levels each sets their own level
 *   before question 1.
 * - The answer never reaches a phone before the result.
 */
import type { GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { judge, openCard, tokens, type GsAnswer, type Verdict } from './judge';
import type { GsQuestion } from './questions';
import { act, cardOf, createState, eligible, type GsAction, type GsLevelMode, type GsState } from './rules';

export const GSR_READY_MS = 6000;
export const GSR_LEVELS_MS = 20_000;
export const GSR_RESULT_MS = 7000;

export interface GsRoomOptions {
  cap?: number;
  mode?: GsLevelMode;
  names?: string[];
  computerSeats?: number[];
  timerOn?: boolean;
}
export interface GsRoomState {
  g: GsState;
  names: string[];
  computerSeats?: number[];
  /** The last answer judged, for the screens. */
  tried: { seat: Seat; verdict: Verdict; said: string } | null;
  result: GameStatus;
  /** Only in views: the card as a phone may see it (the whole card once it is over). */
  q?: GsQuestion;
}
export type GsRoomMove =
  | { kind: 'power' }
  | { kind: 'unpower' }
  | { kind: 'level'; lvl: number }
  | { kind: 'buzz' }
  | { kind: 'answer'; answer: GsAnswer };

/**
 * Time to answer once buzzed: typing a paragraph takes longer than tapping a word. A paragraph gets
 * 40 seconds plus 3 a word (90 to 180 seconds), from its length only: the number of mistakes stays
 * hidden, as the card intends.
 */
export function answerMs(q: GsQuestion): number {
  if (q.kind === 'para') return Math.min(180_000, Math.max(90_000, 40_000 + 3000 * (q.show ?? '').trim().split(/\s+/).length));
  if (q.kind === 'rw' || q.t === 'spot') return 45_000;
  if (q.t === 'colloc') return 15_000;
  return 30_000;
}

function step(s: GsRoomState, a: GsAction, rng: Rng, events: GameEvent[]): GsRoomState {
  const r = act(s.g, a, { rng, now: 0, names: s.names, computerSeats: s.computerSeats });
  if (!r.ok) throw new Error(r.state.notice || 'Not now.');
  for (const sound of r.sounds) events.push({ kind: sound });
  const g = r.state;
  const result: GameStatus = g.phase === 'done' && g.winner !== null ? { kind: 'won', winners: [g.winner] } : { kind: 'playing' };
  if (result.kind === 'won') events.push({ kind: 'win', winners: result.winners });
  return { ...s, g, result };
}

const headStart = (g: GsState) => g.phase === 'live' && g.aim !== null && g.hs > 0 && !g.hsDone;

export function setupRoom(players: number, o: GsRoomOptions, rng: Rng): GsRoomState {
  const names = Array.from({ length: players }, (_, i) => o.names?.[i] ?? `Player ${i + 1}`);
  // The engine's own clocks only mark time here; the server's clock decides when they run out.
  const g = createState(players, { cap: o.cap, mode: o.mode, shot: o.timerOn === false ? 86_400 : 25, hs: 3, ans: 0, stealSec: o.timerOn === false ? 86_400 : 10 }, { rng, now: 0, names });
  return { g, names, computerSeats: o.computerSeats, tried: null, result: { kind: 'playing' } };
}

export function canMove(s: GsRoomState, seat: Seat): boolean {
  if (s.result.kind !== 'playing' || seat >= s.g.n) return false;
  const g = s.g;
  if (g.phase === 'ready') return true;
  if (g.phase === 'answer') return g.buzzer === seat;
  if (g.phase === 'live') return eligible(g).includes(seat) && (!headStart(g) || g.aim === seat);
  if (g.phase === 'steal') return eligible(g).includes(seat);
  return false;
}

/** A short line of what the player answered, for everyone to see at the result. */
function said(q: GsQuestion, a: GsAnswer): string {
  if (a.kind === 'right') return '“It’s right”';
  if (a.kind === 'text') return a.text.slice(0, 140);
  if (a.kind === 'pick') return [q.options?.[a.i], a.text].filter(Boolean).join(' → ').slice(0, 140);
  return a.edits.length ? `${a.edits.length} fix${a.edits.length === 1 ? '' : 'es'}` : 'no fixes';
}

export function applyMove(state: GsRoomState, seat: Seat, move: GsRoomMove, rng: Rng): Transition<GsRoomState> {
  if (!canMove(state, seat)) throw new Error(state.g.locked[seat] ? 'You are locked out of this one.' : 'Not now.');
  const events: GameEvent[] = [];
  const g = state.g;
  switch (move?.kind) {
    case 'power':
    case 'unpower':
      if (g.phase !== 'ready') throw new Error('Double Down is chosen before the question shows.');
      return { state: step(state, { kind: move.kind, seat }, rng, events), events };
    case 'level':
      if (g.phase !== 'ready') throw new Error('Levels are set before the first question.');
      return { state: step(state, { kind: 'setLevel', seat, lvl: Number(move.lvl) }, rng, events), events };
    case 'buzz':
      if (g.phase !== 'live' && g.phase !== 'steal') throw new Error('Not now.');
      return { state: { ...step(state, { kind: 'buzz', seat }, rng, events), tried: null }, events };
    case 'answer': {
      if (g.phase !== 'answer' || g.buzzer !== seat) throw new Error('Buzz first.');
      const q = cardOf(g);
      const answer = move.answer as GsAnswer;
      if (!answer || typeof answer !== 'object') throw new Error('Answer missing.');
      const verdict = judge(q, answer);
      const a: GsAction = verdict.kind === 'right' ? { kind: 'correct' } : verdict.kind === 'partial' ? { kind: 'partial', found: verdict.found } : { kind: 'wrong' };
      const s = step(state, a, rng, events);
      return { state: { ...s, tried: { seat, verdict, said: said(q, answer) } }, events };
    }
  }
  throw new Error('Unknown move.');
}

export function onTimeout(state: GsRoomState, rng: Rng = Math.random): Transition<GsRoomState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  const g = state.g;
  switch (g.phase) {
    case 'ready':
      return { state: step(state, { kind: 'space' }, rng, events), events };
    case 'live':
      if (headStart(g)) {
        // GO: the others' buzzers go live. The engine reads the head start as over.
        events.push({ kind: 'level' });
        return { state: { ...state, g: { ...g, hsDone: true, timer: { ...g.timer, left: g.timer.total - g.hs * 1000 } } }, events };
      }
      return { state: step({ ...state, g: { ...g, timer: { ...g.timer, left: 0 } } }, { kind: 'tick' }, rng, events), events };
    case 'steal':
      return { state: step({ ...state, g: { ...g, steal: { ...g.steal, left: 0 } } }, { kind: 'tick' }, rng, events), events };
    case 'answer': {
      const seat = g.buzzer!;
      const s = step(state, { kind: 'wrong', auto: true }, rng, events);
      return { state: { ...s, tried: { seat, verdict: { kind: 'wrong' }, said: '' } }, events };
    }
    case 'result':
      return { state: { ...step(state, { kind: 'next' }, rng, events), tried: null }, events };
    default:
      return { state, events };
  }
}

export const turnKey = (s: GsRoomState) => `${s.g.q}:${s.g.sudden}:${s.g.phase}:${s.g.hsDone}:${s.g.buzzer}:${s.g.locked.filter(Boolean).length}`;
export function turnMs(s: GsRoomState): number {
  const g = s.g;
  switch (g.phase) {
    case 'ready':
      return g.mode === 'matched' && g.q === 1 && !g.sudden ? GSR_LEVELS_MS : GSR_READY_MS;
    case 'live':
      if (headStart(g)) return g.hs * 1000;
      return (g.shot - (g.aim !== null ? g.hs : 0)) * 1000;
    case 'steal':
      return g.stealSec * 1000;
    case 'answer':
      // On a phone the card id is redacted; the card it was sent is used instead.
      return g.shot === 86_400 ? g.shot * 1000 : answerMs(s.q ?? cardOf(g));
    default:
      return GSR_RESULT_MS;
  }
}
export function currentSeat(s: GsRoomState): Seat | null {
  if (s.result.kind !== 'playing') return null;
  const g = s.g;
  if (g.phase === 'answer') return g.buzzer;
  if (headStart(g)) return g.aim;
  if (g.phase === 'live' || g.phase === 'steal') {
    const computer = s.computerSeats?.find((seat) => canMove(s, seat));
    if (computer !== undefined) return computer;
  }
  if (g.aim !== null && g.phase === 'ready' && !s.computerSeats?.includes(g.aim)) return g.aim;
  const human = s.names.findIndex((_, seat) => !s.computerSeats?.includes(seat));
  return human < 0 ? null : human;
}

/**
 * Phones never get the answer before the result: the card is sent as openCard shows it, and the
 * engine's card id and used-answer list stay on the server. The whole card comes back at the result.
 */
export function redactGrammar(s: GsRoomState): GsRoomState {
  const g = s.g;
  const q = cardOf(g);
  const open = g.phase === 'result' || g.phase === 'done';
  const tried = !open && s.tried ? { ...s.tried, said: '' } : s.tried;
  return { ...s, tried, q: open ? q : openCard(q), g: { ...g, card: '', usedAns: [] } };
}

function botAnswer(q: GsQuestion, correct: boolean): GsAnswer {
  if (q.kind === 'para') {
    return { kind: 'edits', edits: correct ? [{ at: tokens(q.show ?? '').map((_, i) => i), text: q.a }] : [] };
  }
  if (q.options) {
    const right = q.options.indexOf(q.t === 'colloc' ? q.a : q.wrong ?? '');
    return { kind: 'pick', i: correct ? right : (right + 1) % q.options.length, text: correct && q.t !== 'colloc' ? q.a : undefined };
  }
  if (q.kind === 'rw' && (correct ? q.show === q.a : q.show !== q.a)) return { kind: 'right' };
  return { kind: 'text', text: correct ? q.a : q.show === q.a || q.t === 'spot' ? '' : q.show ?? '' };
}

export const grammarRoomRules: GameRules<GsRoomState, GsRoomMove, GsRoomOptions> = {
  id: 'grammar',
  minPlayers: 2,
  maxPlayers: 6,
  setup: (players, options, rng) => setupRoom(players, options ?? {}, rng),
  currentSeat,
  canMove,
  turnKey,
  turnMs,
  legalMoves: (s, seat) => {
    if (!canMove(s, seat)) return [];
    if (s.g.phase === 'ready') return !s.g.lead && s.g.power[seat]! > 0 && !s.g.powerNow[seat] ? [{ kind: 'power' }] : [];
    if (s.g.phase === 'answer') return [{ kind: 'answer', answer: { kind: 'text', text: '' } }];
    return [{ kind: 'buzz' }];
  },
  applyMove: (s, seat, move, rng) => applyMove(s, seat, move, rng),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  computerDelayMs: (s) => s.g.phase === 'answer' ? 2600 : headStart(s.g) ? 2300 : s.g.mode === '3' ? 5500 : 8200,
  chooseMove: (s, _seat, _level, rng) => {
    if (s.g.phase !== 'answer') return { kind: 'buzz' };
    const q = cardOf(s.g);
    const accuracy = s.g.mode === '3' ? 0.82 : s.g.mode === 'adaptive' ? 0.48 + (s.g.adaptive?.level ?? 1) * 0.1 : 0.65;
    return { kind: 'answer', answer: botAnswer(q, rng() < accuracy - 0.08 * (q.lvl - 1)) };
  },
};

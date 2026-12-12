/**
 * Memory Vault in a room: the computer is the Game Master. Every player is on their own device.
 *
 * Scoring is the one-device engine (rules.ts) unchanged; this module replaces the Game Master's hands:
 * - The server clock opens the vault, runs the study time, closes it, and moves on after the reveal.
 * - Anyone still in buzzes and types the name (for a swap, both names). The server judges it:
 *   small typos are forgiven, and a distinctive first or last name is enough ("Squidward").
 * - While the vault is closed, only what the test shows is sent to phones: the answer stays on the server.
 */
import type { GameEvent, GameRules, GameStatus, Rng, Seat, Transition } from '../../engine/types';
import { editDistance, norm } from '../answers';
import { act, createState, type MvAction, type MvCard, type MvPic, type MvState } from './rules';

export const MVR_READY_MS = 4000;
export const MVR_ANSWER_MS = 25_000;
export const MVR_REVEAL_MS = 6000;

export interface MvRoomOptions {
  cards?: number;
  study?: number;
}
/** One square of the closed vault as phones see it: a picture, or a blank with its label. */
export type MvCell = { pic: MvPic } | { blank: string; ask?: boolean };
export interface MvRoomState {
  g: MvState;
  /** Answer clock seconds while the vault is closed. */
  sec: number;
  tried: { seat: Seat; text: string; ok: boolean } | null;
  result: GameStatus;
  /** Only in views of a closed vault: what the test shows. */
  cells?: MvCell[];
}
export type MvRoomMove = { kind: 'buzz' } | { kind: 'answer'; text: string };

function oneName(guess: string, name: string, others: string[]): boolean {
  const g = norm(guess);
  const a = norm(name);
  if (!g || !a) return false;
  if (g === a || g.replace(/ /g, '') === a.replace(/ /g, '')) return true;
  if (a.length >= 5 && editDistance(g, a) <= (a.length >= 10 ? 2 : 1)) return true;
  // A distinctive first or last word: "Squidward", "Krabs". Not one another picture shares.
  const words = a.split(' ').filter((w) => w.length >= 4);
  const ends = [words[0], words[words.length - 1]].filter(Boolean) as string[];
  return ends.some((w) => (g === w || (w.length >= 6 && editDistance(g, w) <= 1)) && !others.some((o) => norm(o).split(' ').includes(w)));
}

/** Is the typed answer right for this card? For a swap, both names in any order. */
export function isRightAnswer(c: MvCard, text: string): boolean {
  const names = c.pics.map((p) => p[2]);
  const others = (i: number) => names.filter((_, j) => j !== i);
  if (c.type !== 'swap') return oneName(text, names[c.k]!, others(c.k));
  const parts = String(text)
    .split(/\s*(?:,|&|\+|\band\b|\/)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);
  if (parts.length < 2) return false;
  const hit = (i: number) => parts.some((p) => oneName(p, names[i]!, others(i)));
  return hit(c.k) && hit(c.k2);
}

function step(s: MvRoomState, a: MvAction, rng: Rng, events: GameEvent[]): MvRoomState {
  const r = act(s.g, a, { rng, now: 0 });
  if (!r.ok) throw new Error('Not now.');
  for (const sound of r.sounds) events.push({ kind: sound });
  const g = r.state;
  const result: GameStatus = g.phase === 'done' && g.winner !== null ? { kind: 'won', winners: [g.winner] } : { kind: 'playing' };
  if (result.kind === 'won') events.push({ kind: 'win', winners: result.winners });
  return { ...s, g, result };
}
/** The engine's own clock is not used in a room: the server's is. A run-out is forced through it. */
const expire = (g: MvState): MvState => ({ ...g, timer: { ...g.timer, left: 0 } });
const restart = (g: MvState, ms: number): MvState => ({ ...g, timer: { total: ms, left: ms, at: 0 } });

export function setupRoom(players: number, o: MvRoomOptions, rng: Rng): MvRoomState {
  const sec = 20;
  const g = createState(players, { cards: o.cards, study: o.study, sec }, { rng, now: 0 });
  return { g, sec, tried: null, result: { kind: 'playing' } };
}

export function canMove(s: MvRoomState, seat: Seat): boolean {
  if (s.result.kind !== 'playing') return false;
  if (s.g.phase === 'buzz') return s.g.buzz === seat;
  return s.g.phase === 'quiz' && !s.g.locked[seat];
}

export function applyMove(state: MvRoomState, seat: Seat, move: MvRoomMove, rng: Rng): Transition<MvRoomState> {
  if (!canMove(state, seat)) throw new Error(state.g.locked[seat] ? 'You are out for this card.' : 'Not now.');
  const events: GameEvent[] = [];
  if (move?.kind === 'buzz') {
    if (state.g.phase !== 'quiz') throw new Error('Not now.');
    return { state: { ...step(state, { kind: 'buzz', seat }, rng, events), tried: null }, events };
  }
  if (move?.kind === 'answer') {
    if (state.g.phase !== 'buzz' || state.g.buzz !== seat) throw new Error('Buzz first.');
    const text = String(move.text ?? '').slice(0, 80);
    const right = isRightAnswer(state.g.cur, text);
    let s = { ...step(state, { kind: right ? 'correct' : 'wrong' }, rng, events), tried: { seat, text, ok: right } };
    if (s.g.phase === 'quiz') s = { ...s, g: restart(s.g, s.sec * 1000) }; // the steal gets a fresh clock
    return { state: s, events };
  }
  throw new Error('Unknown move.');
}

export function onTimeout(state: MvRoomState, rng: Rng = Math.random): Transition<MvRoomState> {
  if (state.result.kind !== 'playing') return { state, events: [] };
  const events: GameEvent[] = [];
  const g = state.g;
  switch (g.phase) {
    case 'ready':
      return { state: step(state, { kind: 'space' }, rng, events), events };
    case 'study':
    case 'quiz':
      return { state: { ...step({ ...state, g: expire(g) }, { kind: 'tick' }, rng, events), tried: null }, events };
    case 'buzz': {
      // Out of time to answer: counted as wrong.
      let s = { ...step(state, { kind: 'wrong' }, rng, events), tried: { seat: g.buzz!, text: '', ok: false } };
      if (s.g.phase === 'quiz') s = { ...s, g: restart(s.g, s.sec * 1000) };
      return { state: s, events };
    }
    case 'reveal':
      return { state: { ...step(state, { kind: 'next' }, rng, events), tried: null }, events };
    default:
      return { state, events };
  }
}

export const turnKey = (s: MvRoomState) => `${s.g.idx}:${s.g.sudden}:${s.g.phase}:${s.g.buzz}:${s.g.locked.filter(Boolean).length}`;
export function turnMs(s: MvRoomState): number {
  switch (s.g.phase) {
    case 'ready':
      return MVR_READY_MS;
    case 'study':
      return s.g.study * 1000;
    case 'quiz':
      return s.sec * 1000;
    case 'buzz':
      return MVR_ANSWER_MS;
    default:
      return MVR_REVEAL_MS;
  }
}
export function currentSeat(s: MvRoomState): Seat | null {
  if (s.result.kind !== 'playing') return null;
  if (s.g.phase === 'buzz') return s.g.buzz;
  return Math.max(0, s.g.locked.findIndex((l) => !l));
}

/** What the closed vault shows. */
export function cellsOf(c: MvCard): MvCell[] {
  if (c.type === 'missing') return [...c.perm!.map((i) => ({ pic: c.pics[i]! })), { blank: '?', ask: true }];
  if (c.type === 'square') return c.pics.map((_, i) => (i === c.k ? { blank: '?', ask: true } : { blank: String(i + 1) }));
  const pos = [...c.pics];
  [pos[c.k], pos[c.k2]] = [pos[c.k2]!, pos[c.k]!];
  return pos.map((pic) => ({ pic }));
}

/**
 * Phones never learn the answer early. Before the vault closes they get the nine pictures only (not
 * which square will be asked about). While it is closed they get only what the test shows. The whole card comes back at the reveal.
 */
export function redactMemoryVault(s: MvRoomState): MvRoomState {
  const c = s.g.cur;
  if (s.g.phase === 'ready' || s.g.phase === 'study') {
    return { ...s, g: { ...s.g, cur: { ...c, k: -1, k2: -1, perm: undefined } } };
  }
  if (s.g.phase !== 'quiz' && s.g.phase !== 'buzz') return s;
  return { ...s, cells: cellsOf(c), g: { ...s.g, cur: { ...c, pics: [], k: -1, k2: -1, perm: undefined } } };
}

export const memoryVaultRoomRules: GameRules<MvRoomState, MvRoomMove, MvRoomOptions> = {
  id: 'memoryvault',
  minPlayers: 2,
  maxPlayers: 3,
  setup: (players, options, rng) => setupRoom(players, options ?? {}, rng),
  currentSeat,
  canMove,
  turnKey,
  turnMs,
  legalMoves: (s, seat) => (canMove(s, seat) ? [s.g.phase === 'buzz' ? { kind: 'answer', text: '' } : { kind: 'buzz' }] : []),
  applyMove: (s, seat, move, rng) => applyMove(s, seat, move, rng),
  onTimeout: (s) => onTimeout(s),
  status: (s) => s.result,
  chooseMove: () => {
    throw new Error('Memory Vault rooms are people only.');
  },
};

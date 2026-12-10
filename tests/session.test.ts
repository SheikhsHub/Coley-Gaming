import { describe, expect, it } from 'vitest';
import type { GameRules } from '../src/engine/types';
import { playComputerTurn, playMove, startSession, tick, type SeatController } from '../src/engine/session';
import { createTimer, DEFAULT_TURN_MS, isExpired, remainingMs, startTurn } from '../src/engine/timer';
import { seededRng } from '../src/engine/rng';

/** Tiny test game: take 1–3 stones; whoever takes the last stone wins. */
interface Nim { pile: number; turn: number; players: number; winner: number | null }
type Take = 1 | 2 | 3;

const nim: GameRules<Nim, Take> = {
  id: 'nim',
  minPlayers: 2,
  maxPlayers: 3,
  setup: (players) => ({ pile: 10, turn: 0, players, winner: null }),
  currentSeat: (s) => (s.winner === null ? s.turn : null),
  legalMoves: (s) => ([1, 2, 3] as Take[]).filter((n) => n <= s.pile),
  applyMove(s, seat, move) {
    if (!this.legalMoves(s, seat).includes(move)) throw new Error('illegal');
    const pile = s.pile - move;
    return {
      state: { ...s, pile, winner: pile === 0 ? seat : null, turn: (s.turn + 1) % s.players },
      events: [{ kind: 'take', seat, n: move }],
    };
  },
  onTimeout: (s, seat) => ({ state: { ...s, turn: (s.turn + 1) % s.players }, events: [{ kind: 'skip', seat }] }),
  status: (s) => (s.winner === null ? { kind: 'playing' } : { kind: 'won', winners: [s.winner] }),
  chooseMove: (s, _seat, level) => (level === 'challenging' && s.pile % 4 !== 0 ? ((s.pile % 4) as Take) : 1),
};

const humans = (n: number): SeatController[] => Array.from({ length: n }, () => ({ kind: 'human' }));
const rng = seededRng(1);

describe('turn timer', () => {
  it('runs 15 seconds by default and expires exactly at the deadline', () => {
    const t = startTurn(createTimer(true), 1000);
    expect(DEFAULT_TURN_MS).toBe(15_000);
    expect(remainingMs(t, 1000)).toBe(15_000);
    expect(isExpired(t, 15_999)).toBe(false);
    expect(isExpired(t, 16_000)).toBe(true);
    expect(remainingMs(t, 99_999)).toBe(0);
  });

  it('never expires when switched off', () => {
    const t = startTurn(createTimer(false), 0);
    expect(t.deadline).toBeNull();
    expect(isExpired(t, Number.MAX_SAFE_INTEGER)).toBe(false);
  });
});

describe('local session', () => {
  it('rejects a player count outside the game range', () => {
    expect(() => startSession(nim, humans(1), {}, createTimer(true), rng, 0)).toThrow(/2-3 players/);
    expect(() => startSession(nim, humans(4), {}, createTimer(true), rng, 0)).toThrow(/2-3 players/);
  });

  it('rejects a move out of turn', () => {
    const s = startSession(nim, humans(2), {}, createTimer(true), rng, 0);
    expect(() => playMove(nim, s, 1, 1, rng, 0)).toThrow(/turn/);
  });

  it('times out a human: turn is lost, no move is made', () => {
    let s = startSession(nim, humans(2), {}, createTimer(true), rng, 0);
    expect(tick(nim, s, 14_999)).toBe(s);
    s = tick(nim, s, 15_000);
    expect(s.game.pile).toBe(10);
    expect(nim.currentSeat(s.game)).toBe(1);
    expect(s.lastEvents.map((e) => e.kind)).toEqual(['timeout', 'skip']);
    // The next player's clock starts fresh from the timeout.
    expect(s.timer.deadline).toBe(30_000);
  });

  it('restarts the clock after each move', () => {
    let s = startSession(nim, humans(2), {}, createTimer(true), rng, 0);
    s = playMove(nim, s, 0, 2, rng, 9_000);
    expect(s.timer.deadline).toBe(24_000);
    expect(tick(nim, s, 20_000)).toBe(s);
  });

  it('with the timer off, nothing ever times out', () => {
    const s = startSession(nim, humans(2), {}, createTimer(false), rng, 0);
    expect(tick(nim, s, 10 ** 12)).toBe(s);
  });

  it('computer seats are not timed and move when asked', () => {
    let s = startSession(nim, [{ kind: 'human' }, { kind: 'computer', level: 'challenging' }], {}, createTimer(true), rng, 0);
    s = playMove(nim, s, 0, 1, rng, 0); // pile 9, computer to move
    expect(s.timer.deadline).toBeNull();
    expect(playComputerTurn(nim, s, rng, 0)).not.toBe(s);
    s = playComputerTurn(nim, s, rng, 0);
    expect(s.game.pile).toBe(8); // challenging leaves a multiple of 4
    expect(playComputerTurn(nim, s, rng, 0)).toBe(s); // human's turn: no-op
  });

  it('stops the clock and blocks moves once the game is won', () => {
    let s = startSession(nim, humans(2), {}, createTimer(true), rng, 0);
    for (const [seat, n] of [[0, 3], [1, 3], [0, 3], [1, 1]] as const) s = playMove(nim, s, seat, n, rng, 0);
    expect(s.status).toEqual({ kind: 'won', winners: [1] });
    expect(s.timer.deadline).toBeNull();
    expect(() => playMove(nim, s, 0, 1, rng, 0)).toThrow(/over/);
    expect(tick(nim, s, 10 ** 9)).toBe(s);
  });
});

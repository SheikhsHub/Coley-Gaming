import { describe, expect, it } from 'vitest';
import { applyMove, chooseMove, createState, legalMoves, ludiPath, ludiPause, ludiRules, onTimeout, square, target, TRACK_CELLS, HOME_CELLS, cellOf, HOME, type LudiState } from '../src/games/ludi/rules';
import { seededRng } from '../src/engine/rng';

/** An rng that rolls the given die values in order. */
const dice = (...rolls: number[]) => {
  let i = 0;
  return () => (rolls[i++ % rolls.length]! - 1) / 6 + 0.01;
};
const roll = (s: LudiState, n: number) => applyMove(s, s.turn, { kind: 'roll' }, dice(n));
const move = (s: LudiState, piece: number) => applyMove(s, s.turn, { kind: 'move', piece }, dice(1));

describe('Ludi', () => {
  it('board: 52 distinct track squares; each arm reaches its own lane', () => {
    expect(new Set(TRACK_CELLS.map((c) => c.join())).size).toBe(52);
    for (let arm = 0; arm < 4; arm++) {
      const lastTrack = TRACK_CELLS[square(arm, 50)!]!;
      const lane = HOME_CELLS[arm]![0]!;
      // The lane starts next to the last track square.
      expect(Math.abs(lastTrack[0] - lane[0]) + Math.abs(lastTrack[1] - lane[1])).toBe(1);
    }
    expect(cellOf(0, HOME, 0)).toEqual([7, 6]);
  });

  it('two players sit opposite; a 6 brings a piece out and rolls again', () => {
    let s = createState(2);
    expect(s.arms).toEqual([0, 2]);
    s = roll(s, 3).state;
    expect(s.turn).toBe(1); // no move without a 6
    s = roll(s, 6).state;
    expect(legalMoves(s, 1)).toHaveLength(4);
    s = move(s, 0).state;
    expect(s.pieces[1]![0]).toBe(0);
    expect(s.turn).toBe(1);
    expect(s.phase).toBe('roll');
  });

  it('three 6s in a row lose the turn', () => {
    let s: LudiState = { ...createState(2), pieces: [[10, -1, -1, -1], [-1, -1, -1, -1]] };
    s = move(roll(s, 6).state, 0).state;
    s = move(roll(s, 6).state, 0).state;
    const t = roll(s, 6);
    expect(t.events.some((e) => e.kind === 'threesixes')).toBe(true);
    expect(t.state.turn).toBe(1);
  });

  it('landing on a piece sends it home, but not on a safe square', () => {
    // Seat 0 (arm 0) at 5; seat 1 (arm 2) sits on absolute square 9.
    const s: LudiState = { ...createState(2), pieces: [[5, -1, -1, -1], [(9 - 26 + 52) % 52, -1, -1, -1]] };
    const t = move(roll(s, 4).state, 0);
    expect(t.state.pieces[1]![0]).toBe(-1);
    expect(t.events.some((e) => e.kind === 'capture')).toBe(true);
    const safe: LudiState = { ...createState(2), pieces: [[5, -1, -1, -1], [(8 - 26 + 52) % 52, -1, -1, -1]] };
    expect(move(roll(safe, 3).state, 0).state.pieces[1]![0]).not.toBe(-1);
  });

  it('home needs the exact roll; all four home wins', () => {
    expect(target(53, 3)).toBe(56);
    expect(target(53, 4)).toBeNull();
    const s: LudiState = { ...createState(2), pieces: [[56, 56, 56, 54], [-1, -1, -1, -1]] };
    expect(move(roll(s, 2).state, 3).state.result).toEqual({ kind: 'won', winners: [0] });
  });

  it('routes each hop through the visible track, into the home column, and out of the yard', () => {
    expect(ludiPath(0, -1, 0, 2)).toEqual([cellOf(0, -1, 2), TRACK_CELLS[0]]);
    expect(ludiPath(0, 49, 52, 0)).toEqual([TRACK_CELLS[49], TRACK_CELLS[50], HOME_CELLS[0]![0], HOME_CELLS[0]![1]]);
    expect(ludiPath(1, 54, 56, 0)).toEqual([HOME_CELLS[1]![3], HOME_CELLS[1]![4], cellOf(1, HOME, 0)]);
    expect(ludiPause([{ kind: 'move', seat: 0, piece: 0, from: 49, to: 52 }])).toBe(660);
    expect(ludiPause([{ kind: 'roll', seat: 0, die: 3 }])).toBe(0);
  });

  it('timeout passes the turn', () => {
    expect(onTimeout(createState(3), 0).state.turn).toBe(1);
  });

  it('computer games finish, and Challenging usually beats Simple', () => {
    const r = seededRng(11);
    let smartWins = 0;
    for (let g = 0; g < 12; g++) {
      const n = 2 + (g % 3);
      let s = ludiRules.setup(n, {}, r);
      for (let i = 0; i < 20000 && s.result.kind === 'playing'; i++) s = applyMove(s, s.turn, chooseMove(s, s.turn, s.turn === 0 ? 'challenging' : 'simple', r), r).state;
      expect(s.result.kind).toBe('won');
      if (s.result.kind === 'won' && s.result.winners[0] === 0) smartWins++;
    }
    expect(smartWins).toBeGreaterThanOrEqual(5);
  });
});

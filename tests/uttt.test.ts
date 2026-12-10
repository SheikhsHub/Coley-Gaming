import { describe, expect, it } from 'vitest';
import {
  applyMove,
  chooseMove,
  createState,
  legalMoves,
  mineRegions,
  onTimeout,
  utttRules,
  winningLine,
  type UtttState,
} from '../src/games/uttt/rules';
import { seededRng } from '../src/engine/rng';
import type { Rng } from '../src/engine/types';

const rng = seededRng(3);
/** An rng that always returns `v`: picks trap index floor(v*3). */
const fixed = (v: number): Rng => () => v;
const FLIP = fixed(0.1);
const SKIP = fixed(0.5);
const WIPE = fixed(0.9);

/** Plays a list of [seat, cell] moves with no mines. */
function play(s: UtttState, moves: [number, number][], r: Rng = rng): UtttState {
  for (const [seat, cell] of moves) s = applyMove(s, seat, cell, r).state;
  return s;
}

describe('nine-board rules', () => {
  it('starts with all 81 squares open', () => {
    expect(legalMoves(createState(2, []))).toHaveLength(81);
  });

  it('sends the opponent to the board matching the square played', () => {
    const s = play(createState(2, []), [[0, 4 * 9 + 2]]); // centre board, top-right square
    expect(s.forced).toBe(2);
    expect(legalMoves(s).every((c) => Math.floor(c / 9) === 2)).toBe(true);
    expect(legalMoves(s)).toHaveLength(9);
  });

  it('rejects a move outside the forced board, out of turn, or on a taken square', () => {
    const s = play(createState(2, []), [[0, 4 * 9 + 2]]);
    expect(() => applyMove(s, 1, 0, rng)).toThrow(/illegal/);
    expect(() => applyMove(s, 0, 18, rng)).toThrow(/turn/);
    const t = play(createState(2, []), [[0, 0]]);
    expect(() => applyMove(t, 1, 0, rng)).toThrow(/illegal/);
  });

  it('wins a small board with three in a row and frees play when sent to a decided board', () => {
    // Seat 0 takes board 0 (squares 0,1,2). Seat 1 replies inside board 0's targets.
    const s = play(createState(2, []), [
      [0, 0], // -> board 0
      [1, 3], // -> board 3
      [0, 27 + 1], // board 3 square 1 -> board 1
      [1, 9 + 0], // board 1 -> board 0
      [0, 1], // -> board 1
      [1, 9 + 4], // board 1 -> board 4
      [0, 36 + 0], // board 4 -> board 0
      [1, 4], // board 0 -> board 4
      [0, 36 + 2], // board 4 -> board 2
      [1, 18 + 0], // board 2 -> board 0
      [0, 2], // completes 0,1,2 in board 0
    ]);
    expect(s.boards[0]).toBe(0);
    // Seat 0 played local square 2 -> board 2 still open, so forced there.
    expect(s.forced).toBe(2);
    // Sending a player to a decided board lets them play anywhere open.
    const t = createState(2, []);
    t.boards[0] = 0;
    const u = applyMove(t, 0, 45, rng).state; // board 5, local square 0 -> board 0 (decided)
    expect(u.forced).toBeNull();
    expect(legalMoves(u).some((c) => Math.floor(c / 9) === 0)).toBe(false);
    expect(legalMoves(u).length).toBe(81 - 9 - 1);
  });

  it('wins the game with three small boards in a row', () => {
    const s = createState(2, []);
    s.boards = [0, 0, null, null, 1, null, null, 1, null];
    s.cells[18] = 0;
    s.cells[19] = 0;
    s.forced = 2;
    const t = applyMove(s, 0, 20, rng);
    expect(t.state.result).toEqual({ kind: 'won', winners: [0] });
    expect(winningLine(t.state)).toEqual([0, 1, 2]);
    expect(t.events.map((e) => e.kind)).toContain('win');
    expect(legalMoves(t.state)).toEqual([]);
  });

  it('breaks a full big board by most small boards won', () => {
    const s = createState(2, []);
    // No three boards in a row; 4 boards each; board 8 fills with no line.
    s.boards = [0, 1, 0, 0, 1, 1, 1, 0, null];
    const pattern = [0, 1, 0, 1, 1, 0, 1, 0];
    pattern.forEach((v, i) => (s.cells[72 + i] = v));
    s.forced = 8;
    s.turn = 1;
    const t = applyMove(s, 1, 80, rng).state;
    expect(t.boards[8]).toBe('draw');
    expect(t.result).toEqual({ kind: 'draw' }); // 4 boards each
  });

  it('declares the player with more boards the winner when the board fills', () => {
    const s = createState(2, []);
    s.boards = [0, 1, 0, 0, 1, 1, 'draw', 0, null]; // seat 0 holds 4 boards, seat 1 holds 3
    [0, 1, 0, 1, 1, 0, 1, 0].forEach((v, i) => (s.cells[72 + i] = v));
    s.forced = 8;
    s.turn = 1;
    const t = applyMove(s, 1, 80, rng).state;
    expect(t.result).toEqual({ kind: 'won', winners: [0] });
  });
});

describe('mines and traps', () => {
  it('places exactly one mine per small board, or two per quadrant on the big grid', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const nine = utttRules.setup(2, {}, seededRng(seed));
      for (const region of mineRegions('nine')) expect(nine.mineMap.filter((m) => region.includes(m))).toHaveLength(1);
      const grid = utttRules.setup(4, {}, seededRng(seed));
      for (const region of mineRegions('grid')) expect(grid.mineMap.filter((m) => region.includes(m))).toHaveLength(2);
    }
  });

  it('flip: the mark goes to the other player', () => {
    const t = applyMove(createState(2, [40]), 0, 40, FLIP);
    expect(t.state.cells[40]).toBe(1);
    expect(t.events).toContainEqual({ kind: 'mine', seat: 0, cell: 40, trap: 'flip' });
    expect(t.state.mines).toEqual([]);
    expect(t.state.mineMap).toEqual([40]);
  });

  it('flip in 3–4 player mode goes to the next player in turn order', () => {
    const s = createState(3, [55]);
    s.turn = 2;
    const t = applyMove(s, 2, 55, FLIP).state;
    expect(t.cells[55]).toBe(0);
  });

  it('wipe: the mark is removed and the square opens again', () => {
    const t = applyMove(createState(2, [40]), 0, 40, WIPE).state;
    expect(t.cells[40]).toBeNull();
    // Mine is spent: replaying the square later is safe.
    expect(t.mines).toEqual([]);
  });

  it('skip: the player loses their next turn', () => {
    let s = applyMove(createState(2, [40]), 0, 40, SKIP).state; // centre square -> board 4
    expect(s.cells[40]).toBe(0);
    expect(s.turn).toBe(1);
    const t = applyMove(s, 1, 36, rng); // seat 0 should be skipped
    expect(t.events).toContainEqual({ kind: 'skipped', seat: 0 });
    s = t.state;
    expect(s.turn).toBe(1);
    expect(s.skipNext).toEqual([false, false]);
  });

  it('a mine fires only once', () => {
    const s = applyMove(createState(2, [40]), 0, 40, WIPE).state; // centre of centre board -> board 4 again
    const t = applyMove(s, 1, 40, FLIP);
    expect(t.events.some((e) => e.kind === 'mine')).toBe(false);
    expect(t.state.cells[40]).toBe(1);
  });
});

describe('big grid (3–4 players)', () => {
  it('uses a 10×10 grid with no forced board and rotates through every seat', () => {
    let s = createState(4, []);
    expect(s.mode).toBe('grid');
    expect(legalMoves(s)).toHaveLength(100);
    s = play(s, [[0, 0], [1, 99], [2, 50], [3, 9]]);
    expect(s.turn).toBe(0);
  });

  it('four in a row wins, including diagonals', () => {
    const s = createState(3, []);
    [11, 22, 33].forEach((c) => (s.cells[c] = 1));
    s.turn = 1;
    expect(applyMove(s, 1, 44, rng).state.result).toEqual({ kind: 'won', winners: [1] });
    const h = createState(3, []);
    [0, 1, 2].forEach((c) => (h.cells[c] = 0));
    expect(applyMove(h, 0, 3, rng).state.result).toEqual({ kind: 'won', winners: [0] });
  });

  it('three in a row does not win', () => {
    const s = createState(3, []);
    [0, 1].forEach((c) => (s.cells[c] = 0));
    expect(applyMove(s, 0, 2, rng).state.result).toEqual({ kind: 'playing' });
  });
});

describe('timeout', () => {
  it('loses the turn without a move; the forced board carries over', () => {
    const s = play(createState(2, []), [[0, 4 * 9 + 2]]);
    const t = onTimeout(s, 1).state;
    expect(t.turn).toBe(0);
    expect(t.cells.filter((c) => c !== null)).toHaveLength(1);
    expect(t.forced).toBe(2);
  });
});

describe('computer opponent', () => {
  it('always returns a legal move at both levels', () => {
    for (const players of [2, 3, 4]) {
      for (const level of ['simple', 'challenging'] as const) {
        let s = utttRules.setup(players, {}, seededRng(players));
        const r = seededRng(9);
        for (let i = 0; i < 200 && s.result.kind === 'playing'; i++) {
          const m = chooseMove(s, s.turn, level, r);
          expect(legalMoves(s)).toContain(m);
          s = applyMove(s, s.turn, m, r).state;
        }
        expect(s.result.kind).not.toBe('playing');
      }
    }
  });

  it('challenging takes a game win and blocks the opponent’s', () => {
    const s = createState(2, []);
    s.boards = [0, 0, null, 1, 1, null, null, null, null];
    s.cells[18] = 0;
    s.cells[19] = 0;
    s.forced = 2;
    expect(chooseMove(s, 0, 'challenging', rng)).toBe(20);
    const b = createState(2, []);
    b.boards = [1, 1, null, null, null, null, null, null, null];
    b.cells[18] = 1;
    b.cells[19] = 1;
    b.forced = 2;
    expect(chooseMove(b, 0, 'challenging', rng)).toBe(20);
  });

  it('ignores where the mines are', () => {
    const a = createState(2, []);
    const b = createState(2, [40, 4, 13]);
    for (let seed = 1; seed < 20; seed++) {
      expect(chooseMove(a, 0, 'challenging', seededRng(seed))).toBe(chooseMove(b, 0, 'challenging', seededRng(seed)));
    }
  });

  it('challenging beats simple most of the time', () => {
    let wins = 0;
    let losses = 0;
    for (let g = 0; g < 40; g++) {
      const r = seededRng(100 + g);
      let s = utttRules.setup(2, {}, r);
      const strong = g % 2; // alternate who moves first
      while (s.result.kind === 'playing') {
        const m = chooseMove(s, s.turn, s.turn === strong ? 'challenging' : 'simple', r);
        s = applyMove(s, s.turn, m, r).state;
      }
      if (s.result.kind === 'won') s.result.winners[0] === strong ? wins++ : losses++;
    }
    expect(wins).toBeGreaterThan(losses * 2);
  });
});

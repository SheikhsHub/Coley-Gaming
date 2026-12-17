import { describe, expect, it } from 'vitest';
import {
  applyMove,
  canPopCol,
  chooseMove,
  createState,
  dropCell,
  fourRules,
  legalMoves,
  MAX_DROPS_OUT,
  onTimeout,
  popMove,
  COLS,
  ROWS,
} from '../src/games/four/rules';
import { seededRng } from '../src/engine/rng';

const play = (cols: number[], variant: 'classic' | 'dropout' = 'classic') =>
  cols.reduce((s, c) => applyMove(s, s.turn, c).state, createState(variant));

describe('Four in a Row', () => {
  it('discs fall to the lowest empty cell and turns alternate', () => {
    const s = play([3, 3]);
    expect(s.cells[5 * COLS + 3]).toBe(0);
    expect(s.cells[4 * COLS + 3]).toBe(1);
    expect(s.turn).toBe(0);
  });

  it('wins across, down and on a slant', () => {
    expect(play([0, 0, 1, 1, 2, 2, 3]).result).toEqual({ kind: 'won', winners: [0] });
    expect(play([0, 1, 0, 1, 0, 1, 0]).result).toEqual({ kind: 'won', winners: [0] });
    const diag = play([0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]);
    expect(diag.result).toEqual({ kind: 'won', winners: [0] });
    expect(diag.line).toHaveLength(4);
  });

  it('refuses a full column and moves out of turn', () => {
    const s = play([0, 0, 0, 0, 0, 0]);
    expect(dropCell(s.cells, 0)).toBe(-1);
    expect(legalMoves(s)).not.toContain(0);
    expect(() => applyMove(s, 0, 0)).toThrow();
    expect(() => applyMove(s, 1, 2)).toThrow();
  });

  it('a full board with no line is a draw', () => {
    // Column pairs filled in an order that never lines up four.
    const order = [0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 2, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 2, 4, 5, 4, 5, 4, 5, 5, 4, 5, 4, 5, 4, 6, 6, 6, 6, 6, 6];
    const s = play(order);
    expect(s.result).toEqual({ kind: 'draw' });
  });

  it('timeout passes the turn', () => {
    expect(onTimeout(createState(), 0).state.turn).toBe(1);
  });

  it('the computer takes a win and blocks a loss', () => {
    const r = seededRng(3);
    expect(chooseMove(play([0, 6, 1, 6, 2]), 1, 'simple', r)).toBe(3);
    expect(chooseMove(play([0, 6, 1, 6, 2, 6]), 0, 'challenging', r)).toBe(3);
  });

  it('Challenging beats Simple most of the time', () => {
    const r = seededRng(9);
    let wins = 0;
    for (let g = 0; g < 10; g++) {
      let s = fourRules.setup(2, {}, r);
      while (s.result.kind === 'playing') s = applyMove(s, s.turn, chooseMove(s, s.turn, s.turn === g % 2 ? 'challenging' : 'simple', r)).state;
      if (s.result.kind === 'won' && s.result.winners[0] === g % 2) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(8);
  });

  it('Drop Out gives each player 2 bottom-row drops, collapses columns, and spots pop wins', () => {
    let s = createState('dropout');
    expect(s.dropsLeft).toEqual([MAX_DROPS_OUT, MAX_DROPS_OUT]);
    // Classic forbids popping.
    expect(canPopCol(play([3, 3], 'classic'), 0, 3)).toBe(false);

    // Seat 0 drops at col 3 (bottom), seat 1 drops at col 3 (above it), seat 0 pops col 3!
    s = play([3, 3], 'dropout');
    expect(canPopCol(s, 0, 3)).toBe(true);
    expect(canPopCol(s, 0, 0)).toBe(false);
    const popped = applyMove(s, 0, popMove(3));
    expect(popped.events[0]).toEqual({ kind: 'pop', seat: 0, col: 3 });
    expect(popped.state.dropsLeft).toEqual([1, 2]);
    // Seat 1's disc fell into the bottom cell of column 3.
    expect(popped.state.cells[(ROWS - 1) * COLS + 3]).toBe(1);
    expect(popped.state.cells[(ROWS - 2) * COLS + 3]).toBeNull();

    // After 2 drops by Seat 0, Seat 0 cannot pop again.
    let s2 = play([0, 6, popMove(0), 5, 0, 6, popMove(0), 5, 0, 6], 'dropout');
    expect(s2.dropsLeft[0]).toBe(0);
    expect(canPopCol(s2, 0, 0)).toBe(false);
    expect(() => applyMove(s2, 0, popMove(0))).toThrow();

    // Popping a bottom disc can drop a winning 4-in-a-row into place!
    // Seat 0 holds bottom row cols 0, 1, 2; col 3 has Seat 0 at row 5 (bottom) and Seat 0 at row 4.
    // Wait: simpler — col 3 has Seat 0 on row 5, Seat 0 on row 4 (from dropping again) -> actually 0 on 0,1,2 and col 3 has [0 at r5, 1 at r4? No, 0 at r4].
    // Put seat 0 on bottom of cols 0, 1, 2 and seat 0 at row 4 of col 3 (with seat 0 at row 5? That's already 4 in a row!).
    // Instead: row 5 has [0, 0, 0, 1? no seat 0 must own bottom to pop]: put 0 at (r4,0), (r4,1), (r4,2), and col 3 has 0 at r5, 1 at r4, 0 at r3 -> popping col 3 drops (r3,3) to (r4,3) -> 4 across on row 4!
    let chain = createState('dropout');
    chain.cells[(ROWS - 1) * COLS + 0] = 1;
    chain.cells[(ROWS - 2) * COLS + 0] = 0;
    chain.cells[(ROWS - 1) * COLS + 1] = 1;
    chain.cells[(ROWS - 2) * COLS + 1] = 0;
    chain.cells[(ROWS - 1) * COLS + 2] = 1;
    chain.cells[(ROWS - 2) * COLS + 2] = 0;
    chain.cells[(ROWS - 1) * COLS + 3] = 0;
    chain.cells[(ROWS - 2) * COLS + 3] = 1;
    chain.cells[(ROWS - 3) * COLS + 3] = 0;
    const won = applyMove(chain, 0, popMove(3)).state;
    expect(won.result).toEqual({ kind: 'won', winners: [0] });
    expect(won.line).toHaveLength(4);
  });
});

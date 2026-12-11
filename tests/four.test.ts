import { describe, expect, it } from 'vitest';
import { applyMove, chooseMove, createState, dropCell, fourRules, legalMoves, onTimeout, COLS } from '../src/games/four/rules';
import { seededRng } from '../src/engine/rng';

const play = (cols: number[]) => cols.reduce((s, c) => applyMove(s, s.turn, c).state, createState());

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
});

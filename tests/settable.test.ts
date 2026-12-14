import { describe, expect, it } from 'vitest';
import { challengeDate, puzzleForDate, PUZZLES, todayKey } from '../src/games/settable/puzzles';
import { ITEMS, matches, shifted, start, status, takeTurn, type Item, type Slide, type TableState } from '../src/games/settable/rules';

const solutions = [
  ['c3-'],
  ['c2-'],
  ['c3+'],
  ['c2-', 'c0+'],
  ['r3+', 'c0-', 'c1+'],
  ['r3-', 'c2-', 'c2-'],
  ['r3-', 'c0-', 'r2+'],
  ['c1+', 'r1-', 'r1-'],
  ['r3-', 'r2-', 'r0-'],
  ['r2-', 'c1+', 'r0-'],
  ['r3+', 'c0-', 'c0-'],
  ['c1-', 'c3+', 'c1+'],
];

function parse(step: string): Slide {
  return { axis: step[0] === 'r' ? 'row' : 'column', line: Number(step[1]), delta: step[2] === '+' ? 1 : -1 };
}

function play(state: TableState, script: string[]): TableState {
  for (const step of script) {
    const turn = takeTurn(state, parse(step));
    expect(turn).not.toBeNull();
    state = turn!.next;
  }
  return state;
}

describe('Set the Table', () => {
  it('wraps the sliding line and leaves the rest of the board alone', () => {
    const { board } = start(PUZZLES[0]);
    const right = shifted(board, { axis: 'row', line: 0, delta: 1 });
    expect(right[0]).toBe(board[4]);
    expect(right.slice(1, 5)).toEqual(board.slice(0, 4));
    expect(right.slice(5)).toEqual(board.slice(5));
    expect(shifted(right, { axis: 'row', line: 0, delta: -1 })).toEqual(board);
  });

  it('counts an intersecting match once', () => {
    const board = ['CNPNB','CPPNN','PPPBC','CCNBN','NNBPC'].join('').split('') as Item[];
    expect(matches(board)).toEqual([2, 7, 10, 11, 12]);
  });

  it('has a clean starting board and a winning route for all twelve puzzles', () => {
    expect(PUZZLES).toHaveLength(solutions.length);
    PUZZLES.forEach((puzzle, i) => {
      const state = start(puzzle);
      expect(matches(state.board), puzzle.title).toEqual([]);
      expect(status(play(state, solutions[i]!)), puzzle.title).toBe('won');
    });
  });

  it('resolves cascades deterministically and stops moves after a win', () => {
    const state = start(PUZZLES[2]!);
    const move = parse('c3+');
    const turn = takeTurn(state, move)!;
    expect(turn.cascades.length).toBeGreaterThan(1);
    expect(turn.next.movesLeft).toBe(state.movesLeft - 1);
    expect(takeTurn(start(PUZZLES[2]!), move)).toEqual(turn);
    expect(takeTurn(turn.next, move)).toBeNull();
  });

  it('uses UTC date keys, validates them and preserves solutions across the daily rotation', () => {
    expect(todayKey(new Date('2026-12-18T23:00:00-05:00'))).toBe('2026-12-19');
    expect(challengeDate('2026-02-29')).toBeNull();
    expect(challengeDate('2028-02-29')).toBe('2028-02-29');
    for (const day of ['2026-12-14', '2027-01-12', '2026-11-22']) {
      const p = puzzleForDate(day);
      const i = PUZZLES.findIndex((candidate) => candidate.title === p.title);
      expect(p.palette?.slice().sort()).toEqual([...ITEMS].sort());
      expect(status(play(start(p), solutions[i]!))).toBe('won');
      expect(puzzleForDate(day)).toEqual(p);
    }
  });
});

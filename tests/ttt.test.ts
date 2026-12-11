import { describe, expect, it } from 'vitest';
import { applyMove, chooseMove, createState, legalMoves, lines, onTimeout, tttRules, type TttState } from '../src/games/ttt/rules';
import { variantsFor, GAMES } from '../src/games/catalog';
import { seededRng } from '../src/engine/rng';

const play = (s: TttState, cells: number[]) => cells.reduce((x, c) => applyMove(x, x.turn, c).state, s);

describe('Tic Tac Toe', () => {
  it('Classic is 3×3 three in a row; Modern is 6×6 four in a row', () => {
    expect(createState(2, 'classic')).toMatchObject({ size: 3, need: 3 });
    expect(createState(2, 'modern')).toMatchObject({ size: 6, need: 4 });
    expect(lines(3, 3)).toHaveLength(8);
    // 6×6, four in a row: 18 across, 18 down, 9 + 9 slanted.
    expect(lines(6, 4)).toHaveLength(54);
  });

  it('more than two players always get the Modern board, and turns go around', () => {
    const s = createState(4, 'classic');
    expect(s.variant).toBe('modern');
    expect(play(s, [0, 1, 2, 3]).turn).toBe(0);
  });

  it('wins across, down and slanted; a full board with no line is a draw', () => {
    expect(play(createState(2, 'classic'), [0, 3, 1, 4, 2]).result).toEqual({ kind: 'won', winners: [0] });
    expect(play(createState(2, 'modern'), [0, 1, 6, 2, 12, 3, 18]).result).toEqual({ kind: 'won', winners: [0] });
    expect(play(createState(2, 'modern'), [3, 0, 8, 1, 13, 2, 18]).result).toEqual({ kind: 'won', winners: [0] });
    expect(play(createState(2, 'classic'), [0, 1, 2, 4, 3, 5, 7, 6, 8]).result).toEqual({ kind: 'draw' });
  });

  it('refuses taken squares and moves out of turn; timeout passes the turn', () => {
    const s = play(createState(2, 'classic'), [4]);
    expect(() => applyMove(s, 1, 4)).toThrow();
    expect(() => applyMove(s, 0, 0)).toThrow();
    expect(legalMoves(s)).toHaveLength(8);
    expect(onTimeout(s, 1).state.turn).toBe(0);
  });

  it('Challenging Classic never loses to Simple', () => {
    const r = seededRng(4);
    for (let g = 0; g < 30; g++) {
      let s = tttRules.setup(2, { variant: 'classic' }, r);
      const smart = g % 2;
      while (s.result.kind === 'playing') s = applyMove(s, s.turn, chooseMove(s, s.turn, s.turn === smart ? 'challenging' : 'simple', r)).state;
      if (s.result.kind === 'won') expect(s.result.winners).toEqual([smart]);
    }
  });

  it('Modern games with 2–4 computers always finish', () => {
    const r = seededRng(8);
    for (const n of [2, 3, 4])
      for (let g = 0; g < 5; g++) {
        let s = tttRules.setup(n, { variant: 'modern' }, r);
        while (s.result.kind === 'playing') s = applyMove(s, s.turn, chooseMove(s, s.turn, g % 2 ? 'challenging' : 'simple', r)).state;
        expect(s.result.kind).not.toBe('playing');
      }
  });

  it('Setup only offers Classic for two players', () => {
    const t = GAMES.find((g) => g.id === 'ttt')!;
    expect(variantsFor(t, 2).map((v) => v.id)).toEqual(['classic', 'modern']);
    expect(variantsFor(t, 3).map((v) => v.id)).toEqual(['modern']);
  });
});

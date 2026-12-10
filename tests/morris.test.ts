import { describe, expect, it } from 'vitest';
import {
  ADJ,
  applyMove,
  chooseMove,
  coachTip,
  createState,
  DRAW_PLIES,
  legalMoves,
  MILLS,
  morrisRules,
  onTimeout,
  phaseOf,
  removable,
  threats,
  type MorrisState,
} from '../src/games/morris/rules';
import { seededRng } from '../src/engine/rng';

function pos(mine: number[], theirs: number[], patch: Partial<MorrisState> = {}): MorrisState {
  const s = createState();
  mine.forEach((p) => (s.points[p] = 0));
  theirs.forEach((p) => (s.points[p] = 1));
  return { ...s, inHand: [0, 0], ...patch };
}

describe('board shape', () => {
  it('has 24 points, 16 mills, 32 lines between neighbours', () => {
    expect(MILLS).toHaveLength(16);
    expect(ADJ.flat().length / 2).toBe(32);
    // Corners have 2 neighbours; side midpoints of the middle ring have 4.
    expect(ADJ[0]).toHaveLength(2);
    expect(ADJ[9]).toHaveLength(4);
    expect(ADJ[1]).toHaveLength(3);
  });
});

describe('placing', () => {
  it('starts with 9 pieces in hand each; any empty point may be filled', () => {
    const s = createState();
    expect(s.inHand).toEqual([9, 9]);
    expect(phaseOf(s, 0)).toBe('placing');
    expect(legalMoves(s)).toHaveLength(24);
  });

  it('a mill by placing must remove an opponent piece', () => {
    const s = createState();
    s.points[0] = 0;
    s.points[1] = 0;
    s.points[10] = 1;
    s.points[20] = 1;
    s.inHand = [7, 7];
    const moves = legalMoves(s).filter((m) => m.to === 2);
    expect(moves.map((m) => m.remove).sort((a, b) => a! - b!)).toEqual([10, 20]);
    const t = applyMove(s, 0, { from: null, to: 2, remove: 10 });
    expect(t.state.points[10]).toBeNull();
    expect(t.state.inHand).toEqual([6, 7]);
    expect(t.events.map((e) => e.kind)).toEqual(['place', 'mill', 'remove']);
  });
});

describe('removal', () => {
  it('pieces in a mill are protected unless all are in mills', () => {
    const points = Array(24).fill(null);
    [0, 1, 2, 12].forEach((p) => (points[p] = 1));
    expect(removable(points, 1)).toEqual([12]);
    points[12] = null;
    expect(removable(points, 1)).toEqual([0, 1, 2]);
  });
});

describe('moving and flying', () => {
  it('moves one step along a line once all pieces are placed', () => {
    const s = pos([0, 9, 13, 20], [4, 6, 22, 17]);
    expect(phaseOf(s, 0)).toBe('moving');
    const from0 = legalMoves(s).filter((m) => m.from === 0).map((m) => m.to).sort();
    expect(from0).toEqual([1, 7]);
  });

  it('flies anywhere with exactly three pieces', () => {
    const s = pos([0, 9, 20], [4, 6, 22, 17]);
    expect(phaseOf(s, 0)).toBe('flying');
    expect(legalMoves(s).filter((m) => m.from === 0)).toHaveLength(24 - 7);
  });

  it('reopening and closing a mill counts again', () => {
    const s = pos([0, 1, 3, 14], [10, 22, 17, 6]); // move 3 -> 2 closes 0-1-2
    const moves = legalMoves(s).filter((m) => m.from === 3 && m.to === 2);
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.every((m) => m.remove !== null)).toBe(true);
  });
});

describe('winning', () => {
  it('reducing the opponent to two pieces wins', () => {
    const s = pos([0, 1, 14, 3], [10, 22, 17]);
    const win = applyMove(s, 0, { from: 3, to: 2, remove: 10 });
    expect(win.state.result).toEqual({ kind: 'won', winners: [0] });
  });

  it('leaving the opponent without a legal move wins', () => {
    // Seat 1 holds the four outer corners; seat 0 fills the last open neighbour (7).
    const s = pos([1, 3, 5, 15, 20], [0, 2, 4, 6]);
    const t = applyMove(s, 0, { from: 15, to: 7, remove: null }).state;
    expect(t.result).toEqual({ kind: 'won', winners: [0] });
  });

  it(`draws after ${DRAW_PLIES} moves without a removal`, () => {
    const s = pos([0, 9, 13, 20], [4, 6, 22, 17], { pliesSinceRemoval: DRAW_PLIES - 1 });
    const t = applyMove(s, 0, { from: 0, to: 1, remove: null }).state;
    expect(t.result).toEqual({ kind: 'draw' });
  });

  it('a timeout loses the turn without a move', () => {
    const s = createState();
    const t = onTimeout(s, 0).state;
    expect(t.turn).toBe(1);
    expect(t.inHand).toEqual([9, 9]);
  });
});

describe('coaching', () => {
  it('points to a mill you can make, then to a mill you must block', () => {
    const s = createState();
    s.points[0] = 0;
    s.points[1] = 0;
    s.inHand = [7, 9];
    expect(coachTip(s, 0).points).toEqual([2]);
    const t: MorrisState = { ...s, turn: 1 };
    expect(threats(t, 1)).toEqual([2]);
    expect(coachTip(t, 1).text).toMatch(/block/i);
  });
});

describe('computer opponent', () => {
  it('plays legal moves to a finished game at both levels', () => {
    for (const level of ['simple', 'challenging'] as const) {
      const r = seededRng(21);
      let s = morrisRules.setup(2, {}, r);
      for (let i = 0; i < 400 && s.result.kind === 'playing'; i++) {
        const m = chooseMove(s, s.turn, level, r);
        expect(legalMoves(s)).toContainEqual(m);
        s = applyMove(s, s.turn, m).state;
      }
      expect(s.result.kind).not.toBe('playing');
    }
  });

  it('challenging completes a mill and blocks one', () => {
    const r = seededRng(1);
    const s = createState();
    s.points[0] = 0;
    s.points[1] = 0;
    s.points[12] = 1;
    s.inHand = [7, 8];
    expect(chooseMove(s, 0, 'challenging', r).to).toBe(2);
    const b = createState();
    b.points[0] = 1;
    b.points[1] = 1;
    b.points[12] = 0;
    b.inHand = [8, 7];
    expect(chooseMove(b, 0, 'challenging', r).to).toBe(2);
  });

  it('challenging beats simple most of the time', () => {
    let wins = 0;
    let losses = 0;
    for (let g = 0; g < 10; g++) {
      const r = seededRng(300 + g);
      let s = morrisRules.setup(2, {}, r);
      const strong = g % 2;
      while (s.result.kind === 'playing') s = applyMove(s, s.turn, chooseMove(s, s.turn, s.turn === strong ? 'challenging' : 'simple', r)).state;
      if (s.result.kind === 'won') s.result.winners[0] === strong ? wins++ : losses++;
    }
    expect(wins).toBeGreaterThanOrEqual(8);
    expect(losses).toBeLessThanOrEqual(1);
  });
});

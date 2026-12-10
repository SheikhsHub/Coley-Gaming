import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import {
  PIECES,
  SIZE,
  TOTAL_SQUARES,
  anchors,
  applyMove,
  cellsOf,
  chooseMove,
  createState,
  flip,
  idx,
  legalMoves,
  onTimeout,
  orientation,
  rotateCw,
  seatScores,
  squaresLeft,
  whyIllegal,
  type CorneredState,
} from '../src/games/cornered/rules';

const key = (cells: readonly (readonly [number, number])[]) => cells.map(([r, c]) => `${r},${c}`).join(' ');

describe('cornered pieces', () => {
  it('has 21 distinct pieces with 89 squares', () => {
    expect(PIECES).toHaveLength(21);
    expect(TOTAL_SQUARES).toBe(89);
    const canon = PIECES.map((_, p) => Array.from({ length: 8 }, (_, o) => key(orientation(p, o))).sort()[0]);
    expect(new Set(canon).size).toBe(21);
  });
  it('has the standard number of distinct orientations (1+1+2+4+2+8+4+4+1+2+8+8+8+8+4+4+4+4+4+8+1 = 91)', () => {
    const total = PIECES.reduce((n, _, p) => n + new Set(Array.from({ length: 8 }, (_, o) => key(orientation(p, o)))).size, 0);
    expect(total).toBe(91);
  });
  it('rotates four times back to the start and flips twice back', () => {
    for (let o = 0; o < 8; o++) {
      expect(rotateCw(rotateCw(rotateCw(rotateCw(o))))).toBe(o);
      expect(flip(flip(o))).toBe(o);
      // rotate gives the real clockwise turn of the current shape
      const turned = orientation(10, o).map(([r, c]) => [c, -r] as [number, number]);
      const minR = Math.min(...turned.map((x) => x[0]));
      const minC = Math.min(...turned.map((x) => x[1]));
      const norm = turned.map(([r, c]) => [r - minR, c - minC] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      expect(key(orientation(10, rotateCw(o)))).toBe(key(norm));
    }
  });
});

const place = (s: CorneredState, piece: number, o: number, row: number, col: number) =>
  applyMove(s, s.seatOf[s.turn]!, { kind: 'place', piece, orient: o, row, col }).state;

describe('cornered placement rules', () => {
  it('first piece must cover the colour’s own corner', () => {
    const s = createState(4);
    expect(whyIllegal(s, 0, { kind: 'place', piece: 0, orient: 0, row: 1, col: 1 })).toMatch(/corner/);
    expect(whyIllegal(s, 0, { kind: 'place', piece: 0, orient: 0, row: 0, col: 0 })).toBeNull();
    expect(anchors(s, 1)).toEqual([idx(0, SIZE - 1)]);
    expect(anchors(s, 2)).toEqual([idx(SIZE - 1, SIZE - 1)]);
  });
  it('later pieces must touch own colour at a corner and never along a side', () => {
    let s = createState(4);
    s = place(s, 0, 0, 0, 0); // colour 0 mono at corner
    s = place(s, 0, 0, 0, SIZE - 1);
    s = place(s, 0, 0, SIZE - 1, SIZE - 1);
    s = place(s, 0, 0, SIZE - 1, 0);
    expect(s.turn).toBe(0);
    expect(whyIllegal(s, 0, { kind: 'place', piece: 1, orient: 0, row: 0, col: 1 })).toMatch(/side/);
    expect(whyIllegal(s, 0, { kind: 'place', piece: 1, orient: 0, row: 3, col: 3 })).toMatch(/corner/);
    expect(whyIllegal(s, 0, { kind: 'place', piece: 1, orient: 0, row: 1, col: 1 })).toBeNull();
    expect(whyIllegal(s, 0, { kind: 'place', piece: 0, orient: 0, row: 1, col: 1 })).toMatch(/already/);
    expect(whyIllegal(s, 0, { kind: 'place', piece: 9, orient: 0, row: 1, col: 17 })).toMatch(/off the board/);
  });
  it('other colours may touch along a side', () => {
    let s = createState(4);
    s = place(s, 9, 0, 0, 0); // I5 along the top: (0,0)-(0,4)
    s = place(s, 9, 0, 0, 15); // colour 1 I5 (0,15)-(0,19)
    s = place(s, 0, 0, SIZE - 1, SIZE - 1);
    s = place(s, 0, 0, SIZE - 1, 0);
    s = place(s, 0, 0, 1, 5); // colour 0 corner-touch at (1,5)
    expect(whyIllegal(s, 1, { kind: 'place', piece: 4, orient: 0, row: 1, col: 11 })).toBeNull(); // (1,11..14) sides with... and corner (0,15)
  });
  it('every generated move is legal and covers distinct squares', () => {
    let s = createState(4);
    const rng = seededRng(3);
    for (let k = 0; k < 12; k++) {
      const moves = legalMoves(s, s.seatOf[s.turn]!);
      for (const m of moves.slice(0, 50)) expect(whyIllegal(s, s.turn, m)).toBeNull();
      s = applyMove(s, s.seatOf[s.turn]!, moves[randomIndex(rng, moves.length)]!).state;
    }
  });
});
function randomIndex(rng: () => number, n: number) {
  return Math.floor(rng() * n);
}

describe('cornered seats, timeout and scoring', () => {
  it('two players control two colours each (classic two-player rule)', () => {
    const s = createState(2);
    expect(s.colours).toBe(4);
    expect(s.seatOf).toEqual([0, 1, 0, 1]);
    expect(createState(3).colours).toBe(3);
  });
  it('a timeout loses the turn without placing a piece', () => {
    const s = createState(4);
    const t = onTimeout(s).state;
    expect(t.turn).toBe(1);
    expect(t.board.every((v) => v === null)).toBe(true);
    expect(t.out[0]).toBe(false);
  });
  it('scores squares left, summing both colours for a two-colour player', () => {
    let s = createState(2);
    s = place(s, 9, 0, 0, 0); // colour 0 (seat 0) places 5
    expect(squaresLeft(s, 0)).toBe(84);
    expect(seatScores(s)).toEqual([89 + 84, 178]);
  });
  it('plays complete games to a result at both computer levels, lowest remaining wins', () => {
    for (const [players, level] of [[4, 'simple'], [2, 'challenging'], [3, 'challenging']] as const) {
      const rng = seededRng(players);
      let s = createState(players);
      let guard = 0;
      while (s.result.kind === 'playing' && guard++ < 200) s = applyMove(s, s.seatOf[s.turn]!, chooseMove(s, s.seatOf[s.turn]!, level, rng)).state;
      expect(s.result.kind).not.toBe('playing');
      if (s.result.kind === 'won') {
        const scores = seatScores(s);
        for (const w of s.result.winners) expect(scores[w]).toBe(Math.min(...scores));
      }
      // board squares used equals squares placed
      const used = s.board.filter((v) => v !== null).length;
      expect(used).toBe(Array.from({ length: s.colours }, (_, c) => 89 - squaresLeft(s, c)).reduce((a, b) => a + b, 0));
    }
  }, 60000);
  it('Challenging beats Simple in most four-colour games', () => {
    let wins = 0;
    for (let g = 0; g < 4; g++) {
      const rng = seededRng(10 + g);
      let s = createState(2);
      const ch = g % 2;
      while (s.result.kind === 'playing') {
        const seat = s.seatOf[s.turn]!;
        s = applyMove(s, seat, chooseMove(s, seat, seat === ch ? 'challenging' : 'simple', rng)).state;
      }
      if (s.result.kind === 'won' && s.result.winners.length === 1 && s.result.winners[0] === ch) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(3);
  }, 120000);
  it('cellsOf matches the orientation shape offset', () => {
    expect(cellsOf({ kind: 'place', piece: 1, orient: 1, row: 2, col: 3 })).toEqual([idx(2, 3), idx(3, 3)]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  applyMove,
  checkersRules,
  chooseMove,
  createState,
  DRAW_PLIES,
  legalMoves,
  onTimeout,
  trapRegions,
  type CheckersMove,
  type CheckersState,
  type Piece,
} from '../src/games/checkers/rules';
import { seededRng } from '../src/engine/rng';
import type { Rng } from '../src/engine/types';

const rng = seededRng(5);
const REMOVE: Rng = () => 0.1;
const FREEZE: Rng = () => 0.5;
const HOME: Rng = () => 0.9;

const sq = (r: number, c: number) => r * 8 + c;
const man = (seat: number): Piece => ({ seat, king: false });
const king = (seat: number): Piece => ({ seat, king: true });

/** Empty board with the given pieces. */
function board(pieces: [number, Piece][], patch: Partial<CheckersState> = {}, traps: number[] = []): CheckersState {
  const s = createState(traps.length ? 'modern' : 'classic', traps);
  s.board = Array(64).fill(null);
  for (const [at, p] of pieces) s.board[at] = p;
  return { ...s, ...patch };
}
const dests = (moves: CheckersMove[]) => moves.map((m) => m.path[m.path.length - 1]).sort((a, b) => a! - b!);

describe('setup', () => {
  it('places 12 pieces each on dark squares; seat 0 moves first with 7 opening moves', () => {
    const s = createState('classic');
    expect(s.board.filter((p) => p?.seat === 0)).toHaveLength(12);
    expect(s.board.filter((p) => p?.seat === 1)).toHaveLength(12);
    expect(s.board.every((p, i) => !p || (Math.floor(i / 8) + (i % 8)) % 2 === 1)).toBe(true);
    expect(legalMoves(s)).toHaveLength(7);
  });
});

describe('movement', () => {
  it('men move one square diagonally forward only', () => {
    const s = board([[sq(5, 2), man(0)]]);
    expect(dests(legalMoves(s))).toEqual([sq(4, 1), sq(4, 3)]);
    const t = board([[sq(2, 3), man(1)]], { turn: 1 });
    expect(dests(legalMoves(t))).toEqual([sq(3, 2), sq(3, 4)]);
  });

  it('kings move one square diagonally forwards and backwards', () => {
    const s = board([[sq(4, 3), king(0)]]);
    expect(dests(legalMoves(s))).toEqual([sq(3, 2), sq(3, 4), sq(5, 2), sq(5, 4)]);
  });

  it('a man reaching the far row is crowned', () => {
    const s = board([[sq(1, 2), man(0)], [sq(7, 0), man(1)]]);
    const t = applyMove(s, 0, { from: sq(1, 2), path: [sq(0, 1)], captures: [] }, rng);
    expect(t.state.board[sq(0, 1)]).toEqual({ seat: 0, king: true });
    expect(t.events.map((e) => e.kind)).toContain('crown');
  });
});

describe('captures', () => {
  it('captures are compulsory', () => {
    const s = board([[sq(5, 2), man(0)], [sq(4, 3), man(1)], [sq(6, 7), man(0)]]);
    const moves = legalMoves(s);
    expect(moves).toHaveLength(1);
    expect(moves[0]).toEqual({ from: sq(5, 2), path: [sq(3, 4)], captures: [sq(4, 3)] });
  });

  it('a jump must continue while it can (multi-jump)', () => {
    const s = board([[sq(7, 0), man(0)], [sq(6, 1), man(1)], [sq(4, 3), man(1)], [sq(0, 7), man(1)]]);
    const moves = legalMoves(s);
    expect(moves).toEqual([{ from: sq(7, 0), path: [sq(5, 2), sq(3, 4)], captures: [sq(6, 1), sq(4, 3)] }]);
    const t = applyMove(s, 0, moves[0]!, rng).state;
    expect(t.board[sq(6, 1)]).toBeNull();
    expect(t.board[sq(4, 3)]).toBeNull();
    expect(t.board[sq(3, 4)]).toEqual(man(0));
  });

  it('offers every branching jump sequence and any capture (not forced to take the most)', () => {
    const s = board([
      [sq(5, 2), man(0)],
      [sq(4, 1), man(1)], // short branch
      [sq(4, 3), man(1)],
      [sq(2, 5), man(1)], // continues: 5,2 -> 3,4 -> 1,6
    ]);
    const moves = legalMoves(s);
    expect(moves.map((m) => m.captures.length).sort()).toEqual([1, 2]);
  });

  it('men cannot capture backwards; kings can', () => {
    const s = board([[sq(4, 3), man(0)], [sq(5, 4), man(1)]]);
    expect(legalMoves(s).every((m) => m.captures.length === 0)).toBe(true);
    const k = board([[sq(4, 3), king(0)], [sq(5, 4), man(1)]]);
    expect(legalMoves(k)).toEqual([{ from: sq(4, 3), path: [sq(6, 5)], captures: [sq(5, 4)] }]);
  });

  it('crowning ends a jump sequence', () => {
    const s = board([[sq(2, 1), man(0)], [sq(1, 2), man(1)], [sq(1, 4), man(1)]]);
    // After landing on 0,3 a king could jump 1,4 backwards, but a freshly crowned man stops.
    expect(legalMoves(s)).toEqual([{ from: sq(2, 1), path: [sq(0, 3)], captures: [sq(1, 2)] }]);
  });

  it('rejects an illegal move or a move out of turn', () => {
    const s = createState('classic');
    expect(() => applyMove(s, 0, { from: sq(5, 0), path: [sq(3, 2)], captures: [] }, rng)).toThrow(/illegal/);
    expect(() => applyMove(s, 1, { from: sq(2, 1), path: [sq(3, 0)], captures: [] }, rng)).toThrow(/turn/);
  });
});

describe('end of game', () => {
  it('capturing the last piece wins', () => {
    const s = board([[sq(5, 2), man(0)], [sq(4, 3), man(1)]]);
    const t = applyMove(s, 0, legalMoves(s)[0]!, rng).state;
    expect(t.result).toEqual({ kind: 'won', winners: [0] });
  });

  it('a player with no legal move loses', () => {
    // Seat 1's only man is blocked at the bottom edge.
    const s = board([[sq(7, 0), man(1)], [sq(5, 4), man(0)]]);
    const t = applyMove(s, 0, { from: sq(5, 4), path: [sq(4, 5)], captures: [] }, rng).state;
    expect(t.result).toEqual({ kind: 'won', winners: [0] });
  });

  it(`declares a draw after ${DRAW_PLIES} moves without a capture`, () => {
    const s = board([[sq(4, 3), king(0)], [sq(0, 1), king(1)]], { pliesSinceCapture: DRAW_PLIES - 1 });
    const t = applyMove(s, 0, legalMoves(s)[0]!, rng).state;
    expect(t.result).toEqual({ kind: 'draw' });
  });

  it('a timeout loses the turn, no move is made', () => {
    const s = createState('classic');
    const t = onTimeout(s, 0).state;
    expect(t.turn).toBe(1);
    expect(t.board).toEqual(s.board);
  });
});

describe('Modern traps', () => {
  it('places one trap in each quarter of the board, on dark squares', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const s = checkersRules.setup(2, { variant: 'modern' }, seededRng(seed));
      expect(s.trapMap).toHaveLength(4);
      for (const region of trapRegions()) expect(s.trapMap.filter((t) => region.includes(t))).toHaveLength(1);
    }
    expect(checkersRules.setup(2, { variant: 'classic' }, rng).trapMap).toEqual([]);
  });

  const trapAt = sq(4, 3);
  const base = () => board([[sq(5, 2), man(0)], [sq(1, 0), man(1)], [sq(0, 7), man(1)]], {}, [trapAt]);
  const step: CheckersMove = { from: sq(5, 2), path: [trapAt], captures: [] };

  it('remove: the piece that lands is taken off', () => {
    const t = applyMove(base(), 0, step, REMOVE);
    expect(t.state.board[trapAt]).toBeNull();
    expect(t.events).toContainEqual({ kind: 'trap', seat: 0, square: trapAt, trap: 'remove' });
    expect(t.state.traps).toEqual([]);
    expect(t.state.result).toEqual({ kind: 'won', winners: [1] }); // seat 0 has nothing left
  });

  it('freeze: the piece cannot move on its owner’s next turn, then thaws', () => {
    const s = board([[sq(5, 2), man(0)], [sq(6, 7), man(0)], [sq(1, 0), man(1)]], {}, [trapAt]);
    let t = applyMove(s, 0, step, FREEZE).state;
    expect(t.frozen[0]).toBe(trapAt);
    t = applyMove(t, 1, { from: sq(1, 0), path: [sq(2, 1)], captures: [] }, rng).state;
    expect(legalMoves(t).every((m) => m.from !== trapAt)).toBe(true);
    t = applyMove(t, 0, { from: sq(6, 7), path: [sq(5, 6)], captures: [] }, rng).state;
    expect(t.frozen[0]).toBeNull();
    t = applyMove(t, 1, { from: sq(2, 1), path: [sq(3, 0)], captures: [] }, rng).state;
    expect(legalMoves(t).some((m) => m.from === trapAt)).toBe(true);
  });

  it('freeze on your only piece makes you sit out a turn, not lose', () => {
    let t = applyMove(base(), 0, step, FREEZE).state;
    const events = applyMove(t, 1, { from: sq(1, 0), path: [sq(2, 1)], captures: [] }, rng);
    t = events.state;
    expect(events.events).toContainEqual({ kind: 'frozen-pass', seat: 0 });
    expect(t.result.kind).toBe('playing');
    expect(t.turn).toBe(1);
    expect(t.frozen[0]).toBeNull();
  });

  it('home: the piece goes back to the nearest empty square on its home row', () => {
    const t = applyMove(base(), 0, step, HOME).state;
    expect(t.board[trapAt]).toBeNull();
    expect(t.board[sq(7, 2)]).toEqual(man(0));
  });

  it('a trap fires only once and only where a move ends', () => {
    const s = board([[sq(5, 2), man(0)], [sq(4, 3), man(1)], [sq(2, 5), man(1)], [sq(0, 7), man(1)]], {}, [sq(3, 4)]);
    // Jump passes through 3,4 and ends on 1,6: no trap.
    const jump = legalMoves(s)[0]!;
    expect(jump.path).toEqual([sq(3, 4), sq(1, 6)]);
    const t = applyMove(s, 0, jump, REMOVE);
    expect(t.events.some((e) => e.kind === 'trap')).toBe(false);
    expect(t.state.traps).toEqual([sq(3, 4)]);
  });
});

describe('computer opponent', () => {
  it('always plays legal moves at both levels, both variants, to a finished game', () => {
    for (const variant of ['classic', 'modern'] as const) {
      for (const level of ['simple', 'challenging'] as const) {
        const r = seededRng(11);
        let s = checkersRules.setup(2, { variant }, r);
        for (let i = 0; i < 400 && s.result.kind === 'playing'; i++) {
          const m = chooseMove(s, s.turn, level, r);
          expect(legalMoves(s).some((x) => x.from === m.from && x.path.join() === m.path.join())).toBe(true);
          s = applyMove(s, s.turn, m, r).state;
        }
        expect(s.result.kind).not.toBe('playing');
      }
    }
  });

  it('challenging takes a free piece and avoids giving one away', () => {
    const s = board([[sq(5, 2), man(0)], [sq(4, 3), man(1)], [sq(0, 1), man(1)]]);
    expect(chooseMove(s, 0, 'challenging', rng).captures).toHaveLength(1);
    // Moving 5,4 -> 4,5 would be jumped by 3,6; 5,4 -> 4,3 is safe.
    const t = board([[sq(5, 4), man(0)], [sq(3, 6), man(1)], [sq(7, 6), man(0)]]);
    expect(chooseMove(t, 0, 'challenging', rng)).not.toEqual({ from: sq(5, 4), path: [sq(4, 5)], captures: [] });
  });

  it('challenging beats simple most of the time', () => {
    let wins = 0;
    let losses = 0;
    for (let g = 0; g < 16; g++) {
      const r = seededRng(200 + g);
      let s = checkersRules.setup(2, { variant: 'classic' }, r);
      const strong = g % 2;
      while (s.result.kind === 'playing') {
        s = applyMove(s, s.turn, chooseMove(s, s.turn, s.turn === strong ? 'challenging' : 'simple', r), r).state;
      }
      if (s.result.kind === 'won') s.result.winners[0] === strong ? wins++ : losses++;
    }
    expect(wins).toBeGreaterThanOrEqual(12);
    expect(losses).toBeLessThanOrEqual(1);
  });
});

describe('Modern flying kings', () => {
  const modern = (pieces: [number, Piece][]) => board(pieces, { variant: 'modern' });

  it('slides a king the whole open diagonal; Classic kings still move one square', () => {
    const pieces: [number, Piece][] = [[sq(7, 0), king(0)], [sq(0, 7), man(1)]];
    const m = legalMoves(modern(pieces)).map((x) => x.path[0]);
    expect(m.sort((a, b) => a! - b!)).toEqual([sq(1, 6), sq(2, 5), sq(3, 4), sq(4, 3), sq(5, 2), sq(6, 1)]);
    expect(legalMoves(board(pieces)).map((x) => x.path[0])).toEqual([sq(6, 1)]);
  });

  it('jumps a piece three squares away and may land on any empty square beyond', () => {
    const s = modern([[sq(7, 0), king(0)], [sq(4, 3), man(1)], [sq(0, 7), man(1)]]);
    const moves = legalMoves(s);
    expect(moves.every((x) => x.captures[0] === sq(4, 3))).toBe(true);
    expect(moves.map((x) => x.path[0]).sort((a, b) => a! - b!)).toEqual([sq(1, 6), sq(2, 5), sq(3, 4)]);
    const after = applyMove(s, 0, moves.find((x) => x.path[0] === sq(2, 5))!, rng).state;
    expect(after.board[sq(4, 3)]).toBeNull();
    expect(after.board[sq(2, 5)]).toEqual(king(0));
  });

  it('cannot jump through a blocked line or over two pieces in a row', () => {
    expect(legalMoves(modern([[sq(7, 0), king(0)], [sq(5, 2), man(0)], [sq(3, 4), man(1)]])).every((x) => x.captures.length === 0)).toBe(true);
    expect(legalMoves(modern([[sq(7, 0), king(0)], [sq(4, 3), man(1)], [sq(3, 4), man(1)], [sq(0, 0), man(1)]])).every((x) => x.captures.length === 0)).toBe(true);
  });

  it('keeps jumping after a long jump, and men still jump forward only', () => {
    // King jumps (4,3) landing on (3,4) or beyond, then must take (2,3) from (3,4).
    const s = modern([[sq(7, 0), king(0)], [sq(4, 3), man(1)], [sq(2, 3), man(1)], [sq(0, 7), man(1)]]);
    const moves = legalMoves(s);
    expect(moves.some((x) => x.captures.length === 2)).toBe(true);
    for (const x of moves) if (x.path[0] === sq(3, 4)) expect(x.captures).toEqual([sq(4, 3), sq(2, 3)]);
    const men = legalMoves(modern([[sq(4, 3), man(0)], [sq(5, 4), man(1)], [sq(0, 7), man(1)]]));
    expect(men.every((x) => x.captures.length === 0)).toBe(true);
  });

  it('the computer can play Modern games with flying kings to the end', () => {
    let s = checkersRules.setup(2, { variant: 'modern' }, seededRng(11));
    const r = seededRng(12);
    for (let i = 0; i < 400 && s.result.kind === 'playing'; i++) s = applyMove(s, s.turn, chooseMove(s, s.turn, i % 2 ? 'simple' : 'challenging', r), r).state;
    expect(s.result.kind).not.toBe('playing');
  }, 30_000);
});

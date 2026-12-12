import { describe, expect, it } from 'vitest';
import { layoutLine, columnsFor, type LaidTile, type Half } from '../src/games/dominoes/layout';
import { applyMove, chooseMove, createState, legalMoves, type DominoState } from '../src/games/dominoes/rules';
import { randomInt, seededRng } from '../src/engine/rng';

const overlap = (a: LaidTile, b: LaidTile) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Two unit halves share an edge of positive length. */
const touching = (p: Half, q: Half) => (Math.abs(p.x - q.x) === 1 && Math.abs(p.y - q.y) < 1) || (Math.abs(p.y - q.y) === 1 && Math.abs(p.x - q.x) < 1);

/** Plays one hand with random legal moves, choosing left and right ends at random. */
function playedLines(seed: number, players: number): DominoState[] {
  const rng = seededRng(seed);
  let s = createState(players, {}, rng);
  const out: DominoState[] = [];
  for (let i = 0; i < 40 && s.result.kind === 'playing' && s.handNo === 1; i++) {
    const moves = legalMoves(s, s.turn);
    const m = moves.length > 1 ? moves[randomInt(rng, moves.length)]! : chooseMove(s, s.turn, 'simple', rng);
    const next = applyMove(s, s.turn, m, rng).state;
    if (next.handNo === 1) out.push(next);
    s = next;
  }
  return out;
}

function check(s: Pick<DominoState, 'line' | 'leftPlays'>, cols: number) {
  const { tiles, height } = layoutLine(s.line, s.leftPlays ?? 0, cols);
  expect(tiles.map((t) => t.tile)).toEqual(s.line.map((t) => t.tile)); // one continuous chain, in order
  for (const t of tiles) {
    expect(t.x, t.tile).toBeGreaterThanOrEqual(0);
    expect(t.x + t.w, t.tile).toBeLessThanOrEqual(cols);
    expect(t.y).toBeGreaterThanOrEqual(0);
    expect(t.y + t.h).toBeLessThanOrEqual(height);
    // Doubles lie crosswise unless they turn a bend or follow one.
  }
  for (let i = 0; i < tiles.length; i++) for (let j = i + 1; j < tiles.length; j++) expect(overlap(tiles[i]!, tiles[j]!), `${tiles[i]!.tile} / ${tiles[j]!.tile}`).toBe(false);
  // Neighbours touch, with matching pips where they meet.
  for (let i = 0; i + 1 < tiles.length; i++) {
    const a = tiles[i]!;
    const b = tiles[i + 1]!;
    const joint = s.line[i]!.b;
    expect(joint).toBe(s.line[i + 1]!.a);
    const meet = a.halves.some((p) => p.v === joint && b.halves.some((q) => q.v === joint && touching(p, q)));
    expect(meet, `${a.tile} → ${b.tile} at ${joint}`).toBe(true);
  }
  expect(tiles[0]!.end).toBe('L');
  if (tiles.length > 1) expect(tiles[tiles.length - 1]!.end).toBe('R');
  return tiles;
}

describe('domino chain layout', () => {
  it('picks 10–22 columns: narrow phones keep pips legible, wide tables use more', () => {
    expect(columnsFor(288)).toBe(11);
    expect(columnsFor(358)).toBe(13);
    expect(columnsFor(1000)).toBe(22);
  });
  it('keeps one continuous chain with matching joints, no overlaps, at phone and laptop widths', () => {
    let bends = 0;
    let crosswise = 0;
    let longest = 0;
    for (let seed = 1; seed <= 120; seed++)
      for (const s of playedLines(seed, 2 + (seed % 3)))
        for (const cols of [11, 13, 22]) {
          const tiles = check(s, cols);
          longest = Math.max(longest, tiles.length);
          crosswise += tiles.filter((t) => t.vertical && t.first === t.second).length;
          // A bend: a standing tile that is not a double.
          bends += tiles.filter((t) => t.vertical && t.first !== t.second).length;
        }
    expect(bends).toBeGreaterThan(0);
    expect(crosswise).toBeGreaterThan(0);
    expect(longest).toBeGreaterThanOrEqual(15);
  });
  it('lays a long chain of every double-six tile on an 11-column phone table', () => {
    // A hand-built 28-long legal line: 6-6 6-5 5-5 5-4 4-4 4-3 3-3 3-2 2-2 2-1 1-1 1-0 0-0 0-6 6-4 4-2 2-0 0-5 5-3 3-1 1-6 6-3 3-0 0-4 4-1 1-5 5-2 2-6
    const seq = [6, 6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1, 0, 0, 6, 4, 2, 0, 5, 3, 1, 6, 3, 0, 4, 1, 5, 2, 6];
    const line = seq.slice(0, -1).map((a, i) => {
      const b = seq[i + 1]!;
      return { a, b, tile: `${Math.min(a, b)}-${Math.max(a, b)}` };
    });
    expect(new Set(line.map((t) => t.tile)).size).toBe(28);
    for (const left of [0, 9, 27]) {
      const tiles = check({ line, leftPlays: left }, 11);
      expect(tiles).toHaveLength(28);
    }
  });
  it('keeps the opening tile in place when the chain grows on the left', () => {
    const open = { a: 6, b: 6, tile: '6-6' };
    const one = layoutLine([open], 0, 13).tiles[0]!;
    const grown = layoutLine([{ a: 2, b: 6, tile: '2-6' }, open, { a: 6, b: 1, tile: '1-6' }], 1, 13).tiles[1]!;
    expect(grown.x).toBe(one.x);
  });
});

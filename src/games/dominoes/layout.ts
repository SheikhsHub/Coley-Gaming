/**
 * Lays the line of play out as one continuous chain that bends back across
 * the table. The opening tile stays put; tiles played on the right run right
 * and then snake downwards, tiles played on the left run left and snake
 * upwards. Doubles lie crosswise. Every position is in "units": a half-tile
 * is 1×1, a tile 2×1 (or 1×2 standing), and rows sit 2 units apart.
 *
 * Pure geometry, no React: the screen scales units to pixels.
 */
import type { Placed } from './rules';

export interface Half {
  x: number;
  y: number;
  v: number;
}

export interface LaidTile {
  tile: string;
  /** Top-left corner and size, in units. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Pips on the left/top half, then the right/bottom half. */
  first: number;
  second: number;
  vertical: boolean;
  /** Which logical end of the line this tile is, if any. */
  end: 'L' | 'R' | null;
  halves: [Half, Half];
}

export interface Layout {
  tiles: LaidTile[];
  width: number;
  height: number;
}

/** Tile scale depends on the viewport. A longer chain wraps instead of shrinking. */
export function columnsFor(width: number): number {
  const targetUnit = width < 480 ? 34 : 46;
  return Math.max(8, Math.min(18, Math.floor(width / targetUnit)));
}

function lay(tile: string, x: number, y: number, vertical: boolean, first: number, second: number): LaidTile {
  const w = vertical ? 1 : 2;
  const h = vertical ? 2 : 1;
  const halves: [Half, Half] = vertical
    ? [{ x, y, v: first }, { x, y: y + 1, v: second }]
    : [{ x, y, v: first }, { x: x + 1, y, v: second }];
  return { tile, x, y, w, h, first, second, vertical, end: null, halves };
}

/**
 * One arm of the chain, from the opening tile outwards. `steps` are the tiles
 * in order away from the centre, each as [toward-centre pips, outward pips].
 * `down` is the direction the arm snakes (true for the right arm).
 */
function arm(steps: { tile: string; inner: number; outer: number }[], cols: number, startX: number, dir: 1 | -1, down: boolean): LaidTile[] {
  const out: LaidTile[] = [];
  let row = 0; // centre line of the current row, in units (row centre = row value + 0.5 for 1-high tiles)
  let cursor = startX; // dir 1: next free x on the right; dir -1: the left edge already used
  let afterTurn = false;
  for (const s of steps) {
    const double = s.inner === s.outer;
    const crosswise = double && !afterTurn;
    const w = crosswise ? 1 : 2;
    const fits = dir === 1 ? cursor + w <= cols - 1 : cursor - w >= 1;
    if (fits) {
      const x = dir === 1 ? cursor : cursor - w;
      if (crosswise) out.push(lay(s.tile, x, row - 0.5, true, s.inner, s.outer));
      // Facing the way the row runs: the toward-centre pips touch the previous tile.
      else out.push(dir === 1 ? lay(s.tile, x, row, false, s.inner, s.outer) : lay(s.tile, x, row, false, s.outer, s.inner));
      cursor = dir === 1 ? cursor + w : cursor - w;
      afterTurn = false;
      continue;
    }
    // The bend: this tile stands upright at the end of the row and turns the chain.
    const x = dir === 1 ? cursor : cursor - 1;
    if (down) out.push(lay(s.tile, x, row, true, s.inner, s.outer));
    else out.push(lay(s.tile, x, row - 1, true, s.outer, s.inner));
    row += down ? 2 : -2;
    cursor = dir === 1 ? x + 1 : x;
    dir = dir === 1 ? -1 : 1;
    afterTurn = true;
  }
  return out;
}

export function layoutLine(line: readonly Placed[], leftPlays: number, cols: number): Layout {
  if (!line.length) return { tiles: [], width: cols, height: 0 };
  const c = Math.min(Math.max(0, leftPlays), line.length - 1);
  const centre = line[c]!;
  const double = centre.a === centre.b;
  const cw = double ? 1 : 2;
  const cx = Math.floor((cols - cw) / 2);
  const mid = double ? lay(centre.tile, cx, -0.5, true, centre.a, centre.b) : lay(centre.tile, cx, 0, false, centre.a, centre.b);
  // Right arm: line[c+1..], each tile's a touches the tile before it.
  const right = arm(line.slice(c + 1).map((t) => ({ tile: t.tile, inner: t.a, outer: t.b })), cols, cx + cw, 1, true);
  // Left arm: line[c-1..0], each tile's b touches the tile after it.
  const left = arm(line.slice(0, c).reverse().map((t) => ({ tile: t.tile, inner: t.b, outer: t.a })), cols, cx, -1, false);
  const tiles = [...left.reverse(), mid, ...right];
  tiles[0]!.end = 'L';
  tiles[tiles.length - 1]!.end = tiles.length === 1 ? 'L' : 'R';
  const minY = Math.min(...tiles.map((t) => t.y));
  const maxY = Math.max(...tiles.map((t) => t.y + t.h));
  for (const t of tiles) {
    t.y -= minY;
    for (const h of t.halves) h.y -= minY;
  }
  return { tiles, width: cols, height: maxY - minY };
}

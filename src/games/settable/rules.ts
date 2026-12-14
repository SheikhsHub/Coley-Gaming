export const SIZE = 5;
export const ITEMS = ['P', 'C', 'N', 'B'] as const;
export type Item = (typeof ITEMS)[number];
export type Slide = { axis: 'row' | 'column'; line: number; delta: -1 | 1 };
export type Counts = Record<Item, number>;

export const LABEL: Record<Item, string> = { P: 'plate', C: 'cup', N: 'napkin', B: 'bowl' };
export const emptyCounts = (): Counts => ({ P: 0, C: 0, N: 0, B: 0 });
export const total = (counts: Counts) => ITEMS.reduce((n, item) => n + counts[item], 0);

export interface Puzzle {
  title: string;
  rows: readonly string[];
  seats: readonly string[];
  moves: number;
  seed: number;
  palette?: readonly Item[];
}

export interface TableState {
  board: Item[];
  needs: Counts[];
  movesLeft: number;
  rng: number;
  palette: readonly Item[];
}

export interface Cascade {
  matched: number[];
  board: Item[];
  drops: Record<number, number>;
  needs: Counts[];
}

export function start(puzzle: Puzzle): TableState {
  const palette = puzzle.palette ?? ITEMS;
  const remap = (item: Item) => palette[ITEMS.indexOf(item)]!;
  const board = puzzle.rows.flatMap((row) => [...row] as Item[]).map(remap);
  const needs = puzzle.seats.map((seat) => {
    const counts = emptyCounts();
    for (const item of seat as Iterable<Item>) counts[remap(item)]++;
    return counts;
  });
  return { board, needs, movesLeft: puzzle.moves, rng: puzzle.seed >>> 0, palette };
}

export function status(state: TableState) {
  if (state.needs.every((need) => total(need) === 0)) return 'won';
  return state.movesLeft === 0 ? 'lost' : 'playing';
}

export function lineIndices(slide: Pick<Slide, 'axis' | 'line'>): number[] {
  return Array.from({ length: SIZE }, (_, i) => slide.axis === 'row' ? slide.line * SIZE + i : i * SIZE + slide.line);
}

export function shifted(board: readonly Item[], slide: Slide): Item[] {
  const next = [...board];
  const line = lineIndices(slide);
  line.forEach((index, i) => { next[line[(i + slide.delta + SIZE) % SIZE]!] = board[index]!; });
  return next;
}

export function matches(board: readonly (Item | null)[]): number[] {
  const found = new Set<number>();
  function scan(line: number[]) {
    let first = 0;
    for (let end = 1; end <= line.length; end++) {
      const item = board[line[first]!];
      if (end < line.length && board[line[end]!] === item) continue;
      if (item && end - first >= 3) line.slice(first, end).forEach((index) => found.add(index));
      first = end;
    }
  }
  for (let line = 0; line < SIZE; line++) {
    scan(lineIndices({ axis: 'row', line }));
    scan(lineIndices({ axis: 'column', line }));
  }
  return [...found].sort((a, b) => a - b);
}

/** Refill at the top. New tiles don't create matches on insertion. Cascades come from pieces settling. */
function refill(board: Item[], cleared: number[], state: TableState) {
  const gone = new Set(cleared);
  const filled: (Item | null)[] = Array(SIZE * SIZE).fill(null);
  const drops: Record<number, number> = {};
  let rng = state.rng;
  for (let col = 0; col < SIZE; col++) {
    let dest = SIZE - 1;
    for (let row = SIZE - 1; row >= 0; row--) {
      const from = row * SIZE + col;
      if (gone.has(from)) continue;
      const to = dest * SIZE + col;
      filled[to] = board[from]!;
      if (row !== dest) drops[to] = dest - row;
      dest--;
    }
    for (let row = dest; row >= 0; row--) drops[row * SIZE + col] = dest + 1;
  }
  for (let index = 0; index < filled.length; index++) {
    if (filled[index] !== null) continue;
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    const offset = (rng >>> 16) % ITEMS.length;
    for (let k = 0; k < ITEMS.length; k++) {
      filled[index] = state.palette[(offset + k) % ITEMS.length]!;
      if (!matches(filled).includes(index)) break;
    }
  }
  return { board: filled as Item[], drops, rng };
}

export function takeTurn(state: TableState, slide: Slide) {
  if (status(state) !== 'playing' || !Number.isInteger(slide.line) || slide.line < 0 || slide.line >= SIZE || Math.abs(slide.delta) !== 1 || (slide.axis !== 'row' && slide.axis !== 'column')) return null;
  const moved = shifted(state.board, slide);
  if (moved.every((item, i) => item === state.board[i])) return null;
  let next = { ...state, board: moved, movesLeft: state.movesLeft - 1 };
  const cascades: Cascade[] = [];
  // The ceiling also bounds the work and animation time if a rare refill keeps chaining.
  while (cascades.length < 12) {
    const matched = matches(next.board);
    if (!matched.length) break;
    const needs = next.needs.map((seat) => ({ ...seat }));
    for (const cell of matched) {
      const item = next.board[cell]!;
      const ready = needs.find((seat) => seat[item] > 0);
      if (ready) ready[item]--;
    }
    const { board, drops, rng } = refill(next.board, matched, next);
    cascades.push({ matched, board, drops, needs });
    next = { ...next, board, needs, rng };
    if (status(next) === 'won') break;
  }
  return { moved, cascades, next };
}

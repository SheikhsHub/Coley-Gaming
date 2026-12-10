import { describe, expect, it } from 'vitest';
import { canonicalMap, commit, generateSecret, placeBalancedMines, shortCode, verify } from '../src/engine/fairplay';
import { seededRng } from '../src/engine/rng';

/** Nine 3×3 regions over cell ids 0..80, like Ultimate Tic Tac Toe. */
const NINE_BOARDS = Array.from({ length: 9 }, (_, b) => Array.from({ length: 9 }, (_, c) => b * 9 + c));

describe('placeBalancedMines', () => {
  it('puts exactly the requested count in every region', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const map = placeBalancedMines(NINE_BOARDS, 1, seededRng(seed));
      expect(map.cells).toHaveLength(9);
      for (const region of NINE_BOARDS) {
        expect(map.cells.filter((c) => region.includes(c))).toHaveLength(1);
      }
    }
  });

  it('spreads mines across all cells of a region over many games', () => {
    const hits = new Map<number, number>();
    for (let seed = 1; seed <= 2000; seed++) {
      const [cell] = placeBalancedMines([NINE_BOARDS[0]!], 1, seededRng(seed)).cells;
      hits.set(cell!, (hits.get(cell!) ?? 0) + 1);
    }
    expect(hits.size).toBe(9);
    for (const n of hits.values()) expect(n).toBeGreaterThan(2000 / 9 / 2);
  });

  it('is deterministic for a seed and returns sorted cells', () => {
    const a = placeBalancedMines(NINE_BOARDS, 2, seededRng(42));
    const b = placeBalancedMines(NINE_BOARDS, 2, seededRng(42));
    expect(a).toEqual(b);
    expect([...a.cells].sort((x, y) => x - y)).toEqual(a.cells);
  });

  it('rejects overlapping regions and regions too small', () => {
    expect(() => placeBalancedMines([[1, 2], [2, 3]], 1, seededRng(1))).toThrow(/more than one region/);
    expect(() => placeBalancedMines([[1]], 2, seededRng(1))).toThrow(/smaller/);
  });
});

describe('lock code', () => {
  it('verifies an honest reveal', async () => {
    const map = placeBalancedMines(NINE_BOARDS, 1, seededRng(7));
    const secret = generateSecret();
    const lock = await commit(map, secret);
    expect(lock.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(lock.short).toBe(shortCode(lock.hash));
    expect(lock.short).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(await verify({ map, secret }, lock.hash)).toBe(true);
  });

  it('fails if the map was changed after the lock', async () => {
    const map = placeBalancedMines(NINE_BOARDS, 1, seededRng(7));
    const secret = generateSecret();
    const lock = await commit(map, secret);
    const moved = { cells: map.cells.map((c, i) => (i === 0 ? (c % 9 === 8 ? c - 1 : c + 1) : c)) };
    expect(await verify({ map: moved, secret }, lock.hash)).toBe(false);
  });

  it('fails if the secret differs', async () => {
    const map = { cells: [3, 14] };
    const lock = await commit(map, 'aa');
    expect(await verify({ map, secret: 'ab' }, lock.hash)).toBe(false);
  });

  it('matches a known SHA-256 value', async () => {
    // sha256("3,14|aa"), computed independently with `printf '3,14|aa' | sha256sum`.
    const lock = await commit({ cells: [14, 3] }, 'aa');
    expect(canonicalMap({ cells: [14, 3] })).toBe('3,14');
    expect(lock.hash).toBe(KNOWN);
  });
});

const KNOWN = '44abe482c5744eb9fca4ae4b1d0671ceeb7fa38a4f43558c4835a0a0ae84b485';

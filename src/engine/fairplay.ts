/**
 * Fair-play system for hidden mines (brief §5).
 *
 * 1. Mines are spread equally: the same count in every region.
 * 2. The map is fixed before the first move.
 * 3. At start, players see a lock code: SHA-256 of the map plus a random secret.
 * 4. At the end, the map and secret are revealed and anyone can recompute the code.
 *
 * In remote games this runs server side so no player's device knows the map.
 */
import type { Rng } from './types';
import { shuffle } from './rng';

export interface MineMap {
  /** Sorted cell ids that hold a mine. */
  cells: number[];
}

export interface Commitment {
  /** Full SHA-256 hex digest; this is what is verified. */
  hash: string;
  /** Short form shown on screen. */
  short: string;
}

export interface Reveal {
  map: MineMap;
  secret: string;
}

/**
 * Places exactly `perRegion` mines in each region.
 * Regions must not overlap and must each have at least `perRegion` cells.
 */
export function placeBalancedMines(regions: readonly (readonly number[])[], perRegion: number, rng: Rng): MineMap {
  if (!Number.isInteger(perRegion) || perRegion < 0) throw new Error('perRegion must be a non-negative integer');
  const seen = new Set<number>();
  const cells: number[] = [];
  for (const region of regions) {
    if (region.length < perRegion) throw new Error('region smaller than mine count');
    for (const cell of region) {
      if (seen.has(cell)) throw new Error(`cell ${cell} appears in more than one region`);
      seen.add(cell);
    }
    cells.push(...shuffle(region, rng).slice(0, perRegion));
  }
  return { cells: cells.sort((a, b) => a - b) };
}

/** Fixed text form of the map, so the same map always hashes the same way. */
export function canonicalMap(map: MineMap): string {
  return [...map.cells].sort((a, b) => a - b).join(',');
}

export function generateSecret(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export async function commit(map: MineMap, secret: string): Promise<Commitment> {
  const hash = await sha256Hex(`${canonicalMap(map)}|${secret}`);
  return { hash, short: shortCode(hash) };
}

export async function verify(reveal: Reveal, expectedHash: string): Promise<boolean> {
  const { hash } = await commit(reveal.map, reveal.secret);
  return hash === expectedHash.toLowerCase();
}

/** First 8 hex digits, grouped for reading aloud: "3F2A-91C0". */
export function shortCode(hash: string): string {
  const s = hash.slice(0, 8).toUpperCase();
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

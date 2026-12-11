/**
 * Saved player stats: a name locked in with a 4-digit PIN, and a win/loss/draw
 * line for every online room game that player finishes.
 *
 * Server only. PINs are stored as salted PBKDF2 hashes; five wrong tries lock
 * a name for 15 minutes. Results are written by the room server when a game
 * ends, so a browser cannot add or change them.
 */
import type { GameStatus, Seat } from '../src/engine/types';
import type { PlayerStats } from '../src/online/protocol';

export interface PlayerRow {
  id: string;
  nameKey: string;
  name: string;
  pinSalt: string;
  pinHash: string;
  failedTries: number;
  /** Epoch ms, or null. */
  lockedUntil: number | null;
}

export type Outcome = 'win' | 'loss' | 'draw';

export interface ResultRow {
  playerId: string;
  game: string;
  outcome: Outcome;
  roomCode: string;
  roomVersion: number;
}

export interface StatsStore {
  findPlayer(nameKey: string): Promise<PlayerRow | null>;
  /** Null if the name was taken in the meantime. */
  createPlayer(row: Omit<PlayerRow, 'id' | 'failedTries' | 'lockedUntil'>): Promise<PlayerRow | null>;
  setTries(id: string, failedTries: number, lockedUntil: number | null): Promise<void>;
  /** The player this phone locked in as last, if any. */
  deviceGet(userId: string): Promise<{ playerId: string; nameKey: string } | null>;
  devicePut(userId: string, playerId: string): Promise<void>;
  record(rows: ResultRow[]): Promise<void>;
  results(): Promise<{ playerId: string; name: string; game: string; outcome: Outcome }[]>;
}

export class StatsError extends Error {}

export const MAX_TRIES = 5;
export const LOCK_MS = 15 * 60_000;
const ITERATIONS = 100_000;

export const nameKey = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function hashPin(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: ITERATIONS }, key, 256);
  return b64(bits);
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Win/loss/draw for each person seat when a game ends. */
export function outcomes(status: GameStatus, seats: Seat[]): Map<Seat, Outcome> {
  const out = new Map<Seat, Outcome>();
  for (const seat of seats) {
    if (status.kind === 'draw') out.set(seat, 'draw');
    else if (status.kind === 'won') out.set(seat, status.winners.includes(seat) ? 'win' : 'loss');
  }
  return out;
}

export function createStatsService(store: StatsStore, now: () => number = Date.now) {
  /** Locks in a name with a PIN (new name: starts its record; known name: checks the PIN). */
  async function lockIn(userId: string, name: string, pin: string): Promise<{ playerId: string; created: boolean; name: string }> {
    if (!/^\d{4}$/.test(pin)) throw new StatsError('The PIN is 4 numbers.');
    const key = nameKey(name);
    if (!key) throw new StatsError('Please type a name.');
    let player = await store.findPlayer(key);
    let created = false;
    if (!player) {
      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      player = await store.createPlayer({ nameKey: key, name, pinSalt: salt, pinHash: await hashPin(pin, salt) });
      created = Boolean(player);
      player ??= await store.findPlayer(key);
      if (!player) throw new StatsError('Could not save that name. Try again.');
    }
    if (!created) {
      const t = now();
      if (player.lockedUntil && player.lockedUntil > t) {
        throw new StatsError(`Too many wrong PINs for ${player.name}. Try again in ${Math.ceil((player.lockedUntil - t) / 60_000)} minutes.`);
      }
      if (!sameText(await hashPin(pin, player.pinSalt), player.pinHash)) {
        const tries = player.failedTries + 1;
        await store.setTries(player.id, tries >= MAX_TRIES ? 0 : tries, tries >= MAX_TRIES ? t + LOCK_MS : null);
        throw new StatsError(
          tries >= MAX_TRIES
            ? `Too many wrong PINs for ${player.name}. Try again in 15 minutes.`
            : `Wrong PIN for ${player.name}. ${player.name} is already saved, so use the PIN picked the first time.`,
        );
      }
      if (player.failedTries || player.lockedUntil) await store.setTries(player.id, 0, null);
    }
    await store.devicePut(userId, player.id);
    return { playerId: player.id, created, name: player.name };
  }

  /** The saved player for this phone, if it locked in under this same name before. */
  async function linked(userId: string, name: string): Promise<string | null> {
    try {
      const d = await store.deviceGet(userId);
      return d && d.nameKey === nameKey(name) ? d.playerId : null;
    } catch {
      return null;
    }
  }

  async function record(rows: ResultRow[]) {
    if (rows.length) await store.record(rows);
  }

  async function table(): Promise<PlayerStats[]> {
    const byPlayer = new Map<string, PlayerStats>();
    for (const r of await store.results()) {
      const p = byPlayer.get(r.playerId) ?? { name: r.name, wins: 0, losses: 0, draws: 0, games: {} };
      const g = (p.games[r.game] ??= { wins: 0, losses: 0, draws: 0 });
      const field = r.outcome === 'win' ? 'wins' : r.outcome === 'loss' ? 'losses' : 'draws';
      p[field]++;
      g[field]++;
      byPlayer.set(r.playerId, p);
    }
    return [...byPlayer.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name));
  }

  return { lockIn, linked, record, table };
}

export type StatsService = ReturnType<typeof createStatsService>;

/** In-memory stats for tests. */
export function memoryStatsStore(): StatsStore & { players: Map<string, PlayerRow>; rows: ResultRow[] } {
  const players = new Map<string, PlayerRow>();
  const devices = new Map<string, string>();
  const rows: ResultRow[] = [];
  let n = 0;
  return {
    players,
    rows,
    async findPlayer(key) {
      return [...players.values()].find((p) => p.nameKey === key) ?? null;
    },
    async createPlayer(row) {
      if ([...players.values()].some((p) => p.nameKey === row.nameKey)) return null;
      const p: PlayerRow = { ...row, id: `p${++n}`, failedTries: 0, lockedUntil: null };
      players.set(p.id, p);
      return p;
    },
    async setTries(id, failedTries, lockedUntil) {
      const p = players.get(id);
      if (p) players.set(id, { ...p, failedTries, lockedUntil });
    },
    async deviceGet(userId) {
      const id = devices.get(userId);
      const p = id ? players.get(id) : undefined;
      return p ? { playerId: p.id, nameKey: p.nameKey } : null;
    },
    async devicePut(userId, playerId) {
      devices.set(userId, playerId);
    },
    async record(next) {
      for (const r of next) if (!rows.some((x) => x.playerId === r.playerId && x.roomCode === r.roomCode && x.roomVersion === r.roomVersion)) rows.push(r);
    },
    async results() {
      return rows.map((r) => ({ playerId: r.playerId, name: players.get(r.playerId)!.name, game: r.game, outcome: r.outcome }));
    },
  };
}

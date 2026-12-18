import { describe, expect, it } from 'vitest';
import { createRoomService, type RoomRecord, type RoomStore } from '../server/rooms';
import { packRoomForStorage, unpackRoomFromStorage } from '../server/supabaseStore';
import { seededRng } from '../src/engine/rng';
import { PAUSE_BANK_MS, type RoomConfig, type RoomResponse, type SeatView } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';

/**
 * Audit #2: the oldest deployed SQL shape. `cg_load_room` returns only the columns below,
 * members lose `ready`, and the `host` column never changes after the room is created.
 * Every request goes through a fresh load, as on separate Vercel function instances.
 */
function legacySqlStore() {
  const rows = new Map<string, RoomRecord>();
  const createdHost = new Map<string, string>();
  const viewsSeen: unknown[] = [];
  const store: RoomStore = {
    async load(code) {
      const s = rows.get(code);
      if (!s) return null;
      return unpackRoomFromStorage(structuredClone({
        code: s.code,
        host: createdHost.get(code)!,
        config: s.config,
        phase: s.phase,
        version: s.version,
        session: s.session,
        lock: s.lock,
        resumeAt: s.resumeAt,
        updatedAt: s.updatedAt,
        members: s.members.map(({ userId, seat, name, playerId }) => ({ userId, seat, name, playerId })),
      }) as RoomRecord);
    },
    async save(room, expected, views) {
      const cur = rows.get(room.code);
      if (expected === null ? cur !== undefined : cur?.version !== expected) return false;
      if (expected === null) createdHost.set(room.code, room.host);
      rows.set(room.code, structuredClone(packRoomForStorage(room)));
      viewsSeen.push(structuredClone(views));
      return true;
    },
  };
  return { store, viewsSeen };
}

const ok = (r: RoomResponse): SeatView => {
  if (!r.ok) throw new Error(r.error);
  return r.view;
};
const cfg = (game: RoomConfig['game'], seats: RoomConfig['seats']): RoomConfig => ({ game, seats, profiles: seats.map((_, i) => defaultProfile(i)), timerOn: true });

describe('Supabase round-trips across devices (legacy SQL)', () => {
  it('keeps Ready, Pause/Resume, pause-bank forfeit and host transfer, and never sends __storeMeta to a client', async () => {
    const { store, viewsSeen } = legacySqlStore();
    let t = 5_000_000;
    // Two phones hitting two different server instances that share only the database.
    const phoneA = createRoomService(store, { now: () => t, rng: seededRng(3) });
    const phoneB = createRoomService(store, { now: () => t, rng: seededRng(4) });
    const responses: SeatView[] = [];
    const a = async (r: Parameters<typeof phoneA.handle>[1]) => { const v = ok(await phoneA.handle('ana', r)); responses.push(v); return v; };
    const b = async (r: Parameters<typeof phoneB.handle>[1]) => { const v = ok(await phoneB.handle('ben', r)); responses.push(v); return v; };

    const { code } = await a({ action: 'create', config: cfg('checkers', ['remote', 'remote']), name: 'Ana' });
    await b({ action: 'join', code, name: 'Ben' });
    await a({ action: 'ready', code, ready: true });
    const bothReady = await b({ action: 'ready', code, ready: true });
    expect(bothReady.members.filter((m) => m.ready).length).toBe(2);

    expect((await a({ action: 'start', code })).phase).toBe('playing');

    // Pause on one phone, seen paused on the other; resume charges the bank.
    await a({ action: 'pause', code });
    const seenPaused = await b({ action: 'view', code });
    expect(seenPaused.paused?.seat).toBe(0);
    expect(seenPaused.deadline).toBeNull();
    t += 30_000;
    const resumed = await a({ action: 'resume', code });
    expect(resumed.paused).toBeNull();
    expect(resumed.pauseBanks?.[0]).toBe(PAUSE_BANK_MS - 30_000);
    expect((await b({ action: 'view', code })).pauseBanks?.[0]).toBe(PAUSE_BANK_MS - 30_000);

    // A second pause that runs out forfeits the pauser, settled from the other phone.
    await a({ action: 'pause', code });
    t += PAUSE_BANK_MS;
    const over = await b({ action: 'tick', code });
    expect(over.phase).toBe('over');
    expect(over.forfeitedSeat).toBe(0);
    expect(over.status).toMatchObject({ kind: 'won', winners: [1] });

    // Host leaves: the job passes to Ben, even though the legacy host column never changes.
    await a({ action: 'lobby', code });
    ok(await phoneA.handle('ana', { action: 'leave', code }));
    const afterLeave = await b({ action: 'view', code });
    expect(afterLeave.host).toBe('ben');
    expect(afterLeave.departed?.map((d) => d.name)).toEqual(['Ana']);

    // Nothing that reaches a phone or room_views carries the storage envelope.
    expect(JSON.stringify(responses)).not.toContain('__storeMeta');
    expect(JSON.stringify(viewsSeen)).not.toContain('__storeMeta');
  });
});

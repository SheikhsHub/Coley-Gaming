import { describe, expect, it } from 'vitest';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import { PAUSE_BANK_MS, type RoomConfig, type RoomResponse, type SeatView } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';

function setup() {
  let t = 1_000_000;
  const store = memoryStore();
  const clock = { advance: (ms: number) => (t += ms) };
  const svc = createRoomService(store, { now: () => t, rng: seededRng(11) });
  return { store, svc, clock };
}

const ok = (r: RoomResponse): SeatView => {
  if (!r.ok) throw new Error(r.error);
  return r.view;
};

function cfg(game: RoomConfig['game'], seats: RoomConfig['seats']): RoomConfig {
  return { game, seats, profiles: seats.map((_, i) => defaultProfile(i)), timerOn: true };
}

describe('pregame Ready gate and 3-minute Pause allotment', () => {
  it('requires every seated player in the lobby to hit Ready before starting, and resets Ready on switch', async () => {
    const { svc } = setup();
    const { code } = ok(await svc.handle('host', { action: 'create', config: cfg('checkers', ['remote', 'remote']), name: 'Maya' }));
    ok(await svc.handle('guest', { action: 'join', code, name: 'Devon' }));

    // Nobody is ready yet: start must fail.
    expect(await svc.handle('host', { action: 'start', code })).toMatchObject({ ok: false, error: expect.stringContaining('Ready') });

    // Only host is ready: still blocked.
    const hostReady = ok(await svc.handle('host', { action: 'ready', code, ready: true }));
    expect(hostReady.members.find((m) => m.seat === 0)?.ready).toBe(true);
    expect(await svc.handle('host', { action: 'start', code })).toMatchObject({ ok: false, error: expect.stringContaining('Ready') });

    // Switching games resets ready flags.
    const switched = ok(await svc.handle('host', { action: 'switch', code, config: { game: 'four' } }));
    expect(switched.members.every((m) => !m.ready)).toBe(true);

    // Both players hit Ready: now host can start.
    ok(await svc.handle('host', { action: 'ready', code, ready: true }));
    ok(await svc.handle('guest', { action: 'ready', code, ready: true }));
    const started = ok(await svc.handle('host', { action: 'start', code }));
    expect(started.phase).toBe('playing');
    expect(started.pauseBanks).toEqual([PAUSE_BANK_MS, PAUSE_BANK_MS]);
  });

  it('pauses live human-to-human games, deducts used pause time on resume, and forfeits if 3 minutes expire', async () => {
    const { svc, clock } = setup();
    const { code } = ok(await svc.handle('host', { action: 'create', config: cfg('four', ['remote', 'remote']), name: 'Maya' }));
    ok(await svc.handle('guest', { action: 'join', code, name: 'Devon' }));
    ok(await svc.handle('host', { action: 'ready', code, ready: true }));
    ok(await svc.handle('guest', { action: 'ready', code, ready: true }));
    const started = ok(await svc.handle('host', { action: 'start', code }));

    // Host pauses for 60 seconds, then resumes: 2 minutes remain.
    const paused = ok(await svc.handle('host', { action: 'pause', code }));
    expect(paused.paused?.seat).toBe(0);
    expect(paused.deadline).toBeNull();

    // Moves are blocked while paused, and guest cannot resume host's pause.
    expect(await svc.handle('host', { action: 'move', code, version: paused.version, move: 3 })).toMatchObject({ ok: false, error: expect.stringContaining('paused') });
    expect(await svc.handle('guest', { action: 'resume', code })).toMatchObject({ ok: false });

    clock.advance(60_000);
    const resumed = ok(await svc.handle('host', { action: 'resume', code }));
    expect(resumed.paused).toBeNull();
    expect(resumed.pauseBanks?.[0]).toBe(PAUSE_BANK_MS - 60_000);
    expect(resumed.deadline).not.toBeNull();
    expect(resumed.pauseBanks?.[1]).toBe(PAUSE_BANK_MS);

    // Host pauses again and lets their remaining 2 minutes expire -> host forfeits, guest (seat 1) wins!
    ok(await svc.handle('host', { action: 'pause', code }));
    clock.advance(120_001);
    const forfeited = ok(await svc.handle('guest', { action: 'tick', code }));
    expect(forfeited.phase).toBe('over');
    expect(forfeited.forfeitedSeat).toBe(0);
    expect(forfeited.status).toEqual({ kind: 'won', winners: [1] });
    expect(forfeited.pauseBanks?.[0]).toBe(0);
    expect(started.phase).toBe('playing');
  });
});

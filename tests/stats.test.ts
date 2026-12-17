import { createRoomService, memoryStore } from '../server/rooms';
import { createStatsService, memoryStatsStore, MAX_TRIES, nameKey, outcomes } from '../server/stats';
import { seededRng } from '../src/engine/rng';
import type { RoomConfig, RoomResponse, SeatView } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';

const ok = (r: RoomResponse): SeatView => {
  if (!r.ok) throw new Error(r.error);
  return r.view;
};

function setup() {
  let t = 1_000_000;
  const store = memoryStore();
  const statsStore = memoryStatsStore();
  const clock = () => t;
  const svc = createRoomService(store, { now: clock, rng: seededRng(3) }, createStatsService(statsStore, clock));
  return { svc, store, statsStore, advance: (ms: number) => (t += ms) };
}

const cfg = (game: RoomConfig['game'], seats: RoomConfig['seats']): RoomConfig => ({ game, seats, profiles: seats.map((_, i) => defaultProfile(i)), timerOn: false });

describe('saved player stats', () => {
  it('scores wins, losses and draws for person seats', () => {
    expect([...outcomes({ kind: 'won', winners: [0, 2] }, [0, 1, 2])]).toEqual([[0, 'win'], [1, 'loss'], [2, 'win']]);
    expect([...outcomes({ kind: 'draw' }, [0, 1])]).toEqual([[0, 'draw'], [1, 'draw']]);
    expect(nameKey('  Rowan   REED ')).toBe('rowan reed');
  });

  it('locks in a name with a PIN, records results, and keeps the record across rooms and phones', async () => {
    const { svc, statsStore, advance } = setup();
    const v = ok(await svc.handle('phone-a', { action: 'create', config: cfg('morris', ['remote', 'remote']), name: 'Rowan' }));
    ok(await svc.handle('phone-b', { action: 'join', code: v.code, name: 'Bev' }));
    expect(await svc.handle('phone-a', { action: 'lockin', code: v.code, pin: '12' })).toMatchObject({ ok: false, error: expect.stringContaining('4 numbers') });
    const l = await svc.handle('phone-a', { action: 'lockin', code: v.code, pin: '4321' });
    expect(l).toMatchObject({ ok: true, notice: expect.stringContaining('stats start now') });
    const me = ok(l).members.find((m) => m.name === 'Rowan')!;
    expect(me.stats).toBe(true);
    expect(JSON.stringify(ok(l))).not.toContain('p1'); // the player id stays on the server
    expect(statsStore.players.get('p1')!.pinHash).not.toContain('4321');
    // Play Morris against a computer seat to the end: Rowan's result is saved once.
    const { ONLINE_GAMES } = await import('../src/online/registry');
    const rules = ONLINE_GAMES.morris.rules;
    const c = ok(await svc.handle('phone-a', { action: 'create', config: cfg('morris', ['remote', 'simple']), name: 'Rowan' }));
    expect(c.members[0]!.stats).toBe(true); // same phone, same name: stats on without the PIN
    ok(await svc.handle('phone-a', { action: 'ready', code: c.code, ready: true }));
    let g = ok(await svc.handle('phone-a', { action: 'start', code: c.code }));
    for (let i = 0; i < 5000 && g.phase === 'playing'; i++) {
      advance(10_000);
      if (g.turnSeat === 0) {
        const moves = rules.legalMoves(g.game, 0);
        g = ok(await svc.handle('phone-a', { action: 'move', code: c.code, version: g.version, move: moves[0] }));
      } else g = ok(await svc.handle('phone-a', { action: 'step', code: c.code }));
    }
    expect(g.phase).toBe('over');
    expect(statsStore.rows).toHaveLength(1);
    const expected = g.status.kind === 'draw' ? 'draw' : g.status.kind === 'won' && g.status.winners.includes(0) ? 'win' : 'loss';
    expect(statsStore.rows[0]).toMatchObject({ playerId: 'p1', game: 'morris', outcome: expected });
    // Viewing or ticking the finished room does not count it twice.
    ok(await svc.handle('phone-a', { action: 'tick', code: c.code }));
    expect(statsStore.rows).toHaveLength(1);
    const table = await svc.table();
    expect(table).toMatchObject({ ok: true, players: [{ name: 'Rowan', games: { morris: {} } }] });
    // A new phone needs the PIN; the right PIN continues the same record.
    const d = ok(await svc.handle('phone-c', { action: 'create', config: cfg('morris', ['remote', 'remote']), name: 'rowan' }));
    expect(d.members[0]!.stats).toBeUndefined();
    expect(await svc.handle('phone-c', { action: 'lockin', code: d.code, pin: '0000' })).toMatchObject({ ok: false, error: expect.stringContaining('Wrong PIN') });
    expect(await svc.handle('phone-c', { action: 'lockin', code: d.code, pin: '4321' })).toMatchObject({ ok: true, notice: expect.stringContaining('Welcome back, Rowan') });
    expect(statsStore.players.size).toBe(1);

  });

  it('refuses a wrong PIN and locks the name after repeated tries', async () => {
    const statsStore = memoryStatsStore();
    let t = 0;
    const stats = createStatsService(statsStore, () => t);
    const first = await stats.lockIn('a', 'Asher', '1111');
    expect(first.created).toBe(true);
    await expect(stats.lockIn('b', 'asher', '2222')).rejects.toThrow('Wrong PIN for Asher');
    for (let i = 2; i < MAX_TRIES; i++) await expect(stats.lockIn('b', 'Asher', '2222')).rejects.toThrow('Wrong PIN');
    await expect(stats.lockIn('b', 'Asher', '2222')).rejects.toThrow('Too many');
    await expect(stats.lockIn('b', 'Asher', '1111')).rejects.toThrow('Too many');
    t += 16 * 60_000;
    const back = await stats.lockIn('b', 'ASHER', '1111');
    expect([back.created, back.playerId, back.name]).toEqual([false, first.playerId, 'Asher']);
    // The phone that locked in is linked: same name next time joins with stats on, a different name does not.
    expect(await stats.linked('b', ' asher ')).toBe(first.playerId);
    expect(await stats.linked('b', 'Someone')).toBeNull();
  });
});

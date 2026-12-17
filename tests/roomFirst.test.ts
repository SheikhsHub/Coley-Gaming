/**
 * Room first: a room made from the lobby with no game, people join by code,
 * the host picks and starts, and the same room and code carry on after each
 * game. Synthetic users and names only.
 */
import { describe, expect, it } from 'vitest';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import { OPEN_ROOM, OPEN_ROOM_MAX, TABLE_SEAT, type RoomResponse, type SeatView } from '../src/online/protocol';
import type { SpadesState } from '../src/games/spades/rules';
import { HIDDEN_CARD } from '../src/online/registry';

function setup() {
  let t = 3_000_000;
  const svc = createRoomService(memoryStore(), { now: () => t, rng: seededRng(9) });
  return { svc, advance: (ms: number) => (t += ms) };
}
const ok = (r: RoomResponse): SeatView => {
  if (!r.ok) throw new Error(r.error);
  return r.view;
};

async function openRoom(guests = 2) {
  const env = setup();
  const room = ok(await env.svc.handle('host', { action: 'open', name: 'Tester A' }));
  for (let i = 0; i < guests; i++) ok(await env.svc.handle(`g${i}`, { action: 'join', code: room.code, name: `Guest ${i + 1}` }));
  return { ...env, code: room.code, room };
}

describe('room first', () => {
  it('the host gets a code at once; friends join by code before any game is picked', async () => {
    const { svc } = setup();
    const r = ok(await svc.handle('host', { action: 'open', name: 'Tester A' }));
    expect(r.code).toMatch(/^[A-Z0-9]{5}$/);
    expect([r.phase, r.config.game, r.seat, r.game]).toEqual(['lobby', OPEN_ROOM, 0, null]);
    expect(r.config.seats).toEqual(['remote']);
    const g = ok(await svc.handle('g0', { action: 'join', code: r.code, name: 'Guest 1' }));
    expect(g.seat).toBe(1);
    expect(g.members.map((m) => m.name)).toEqual(['Tester A', 'Guest 1']);
    expect(new Set(g.config.profiles.map((p) => p.icon)).size).toBe(2);
    // The shared link carries the same code (/?room=CODE); the code is case-insensitive at join.
    expect(ok(await svc.handle('g1', { action: 'join', code: r.code.toLowerCase(), name: 'Guest 2' })).seat).toBe(2);
  });

  it('holds up to the biggest group any game takes', async () => {
    const { svc, code } = await openRoom(OPEN_ROOM_MAX - 1);
    expect(await svc.handle('extra', { action: 'join', code, name: 'Extra' })).toEqual({ ok: false, error: 'This room is full.' });
  });

  it('only the host picks and starts; nothing starts before a game is picked', async () => {
    const { svc, code } = await openRoom(2);
    expect(await svc.handle('g0', { action: 'start', code })).toMatchObject({ ok: false, error: 'Only the host can start the game.' });
    expect(await svc.handle('host', { action: 'start', code })).toMatchObject({ ok: false, error: 'Pick a game first.' });
    expect(await svc.handle('g0', { action: 'switch', code, config: { game: 'imposter' } })).toMatchObject({ ok: false, error: 'Only the host can pick the game.' });
    const picked = ok(await svc.handle('host', { action: 'switch', code, config: { game: 'imposter' } }));
    expect(picked.code).toBe(code);
    expect(picked.config.game).toBe('imposter');
    expect(picked.members.map((m) => [m.seat, m.name])).toEqual([[0, 'Tester A'], [1, 'Guest 1'], [2, 'Guest 2']]);
    expect(await svc.handle('g1', { action: 'start', code })).toMatchObject({ ok: false, error: 'Only the host can start the game.' });
    for (const id of ['host', 'g0', 'g1']) ok(await svc.handle(id, { action: 'ready', code, ready: true }));
    expect(ok(await svc.handle('host', { action: 'start', code })).phase).toBe('playing');
  });

  it('a game too small or too big for the group is refused with the reason, and everyone stays', async () => {
    const { svc, code } = await openRoom(2);
    expect(await svc.handle('host', { action: 'switch', code, config: { game: 'morris' } })).toMatchObject({ ok: false, error: 'That game is for up to 2 players.' });
    expect(await svc.handle('host', { action: 'switch', code, config: { game: 'mystery' } })).toMatchObject({ ok: false, error: 'That game needs at least 4 people.' });
    const still = ok(await svc.handle('g0', { action: 'view', code }));
    expect([still.config.game, still.members.length, still.phase]).toEqual([OPEN_ROOM, 3, 'lobby']);
    // A game that fits works straight after.
    expect(ok(await svc.handle('host', { action: 'switch', code, config: { game: 'ttt', variant: 'modern' } })).config.seats).toEqual(['remote', 'remote', 'remote']);
  });

  it('refresh and reconnect give back the same seat, before and during a game', async () => {
    const { svc, code } = await openRoom(1);
    expect(ok(await svc.handle('g0', { action: 'join', code, name: 'Guest 1' })).seat).toBe(1);
    expect(ok(await svc.handle('host', { action: 'join', code, name: 'Tester A' })).seat).toBe(0);
    ok(await svc.handle('host', { action: 'switch', code, config: { game: 'four' } }));
    for (const id of ['host', 'g0']) ok(await svc.handle(id, { action: 'ready', code, ready: true }));
    const playing = ok(await svc.handle('host', { action: 'start', code }));
    const back = ok(await svc.handle('g0', { action: 'join', code, name: 'Guest 1' }));
    expect([back.seat, back.phase, back.version]).toEqual([1, 'playing', playing.version]);
    // A stranger cannot join mid-game.
    expect(await svc.handle('late', { action: 'join', code, name: 'Late' })).toMatchObject({ ok: false });
  });

  it('back to the room lobby keeps the room and code; the host picks the next game', async () => {
    const { svc, code } = await openRoom(1);
    ok(await svc.handle('host', { action: 'switch', code, config: { game: 'four' } }));
    for (const id of ['host', 'g0']) ok(await svc.handle(id, { action: 'ready', code, ready: true }));
    ok(await svc.handle('host', { action: 'start', code }));
    const lobby = ok(await svc.handle('g0', { action: 'lobby', code }));
    expect([lobby.phase, lobby.code, lobby.members.length, lobby.config.game]).toEqual(['lobby', code, 2, 'four']);
    // Connect Four seats two, so a third friend is turned away until the host picks a bigger game.
    expect(await svc.handle('g1', { action: 'join', code, name: 'Guest 2' })).toMatchObject({ ok: false, error: 'This room is full.' });
    ok(await svc.handle('host', { action: 'switch', code, config: { game: 'thinktwice' } }));
    const next = ok(await svc.handle('g1', { action: 'join', code, name: 'Guest 2' }));
    expect(next.config.seats).toEqual(['remote', 'remote', 'remote']);
    for (const id of ['host', 'g0', 'g1']) ok(await svc.handle(id, { action: 'ready', code, ready: true }));
    expect(ok(await svc.handle('host', { action: 'start', code })).phase).toBe('playing');
  });

  it('Spades privacy holds in a room-first room: the table screen joins early and never sees a hand', async () => {
    const { svc, code } = await openRoom(1);
    expect(ok(await svc.handle('tv', { action: 'watch', code, name: 'Table screen' })).seat).toBe(TABLE_SEAT);
    expect(await svc.handle('tv', { action: 'switch', code, config: { game: 'spades' } })).toMatchObject({ ok: false });
    const sp = ok(await svc.handle('host', { action: 'switch', code, config: { game: 'spades' } }));
    expect(sp.config.seats).toEqual(['remote', 'remote', 'simple', 'simple']);
    expect(sp.members.some((m) => m.seat === TABLE_SEAT)).toBe(true);
    for (const id of ['host', 'g0']) ok(await svc.handle(id, { action: 'ready', code, ready: true }));
    ok(await svc.handle('host', { action: 'start', code }));
    const table = ok(await svc.handle('tv', { action: 'view', code }));
    expect((table.game as SpadesState).hands.flat().every((c) => c === HIDDEN_CARD)).toBe(true);
    // Picking a game without a table later sends table screens away; players stay.
    ok(await svc.handle('host', { action: 'lobby', code }));
    const morris = ok(await svc.handle('host', { action: 'switch', code, config: { game: 'morris' } }));
    expect(morris.members.map((m) => m.seat)).toEqual([0, 1]);
  });

  it('a browser cannot create an open room with its own seats', async () => {
    const { svc } = setup();
    const r = await svc.handle('h', { action: 'create', config: { game: OPEN_ROOM, seats: Array(20).fill('remote'), profiles: [], timerOn: true }, name: 'X' });
    expect(r).toMatchObject({ ok: false, error: 'That game cannot be played online.' });
  });
});

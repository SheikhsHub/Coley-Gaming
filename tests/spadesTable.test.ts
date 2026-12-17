/**
 * Spades privacy: hands live on each player's own phone; a shared screen joins
 * as the table and sees every hand face down. Synthetic names and users only.
 */
import { describe, expect, it } from 'vitest';
import { createRoomService, memoryStore, COMPUTER_DELAY_MS } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import { HIDDEN_CARD, ONLINE_GAMES } from '../src/online/registry';
import { TABLE_SEAT, type RoomConfig, type RoomResponse, type SeatView } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';
import type { SpadesState } from '../src/games/spades/rules';

function setup() {
  let t = 2_000_000;
  const store = memoryStore();
  const clock = { advance: (ms: number) => (t += ms) };
  const svc = createRoomService(store, { now: () => t, rng: seededRng(11) });
  return { store, svc, clock };
}
const ok = (r: RoomResponse): SeatView => {
  if (!r.ok) throw new Error(r.error);
  return r.view;
};
const spades = (seats: RoomConfig['seats']): RoomConfig => ({ game: 'spades', seats, profiles: seats.map((_, i) => defaultProfile(i)), timerOn: true });
const hands = (v: SeatView) => (v.game as SpadesState).hands;
const faceUp = (h: string[]) => h.filter((c) => c !== HIDDEN_CARD).length;

async function room() {
  const env = setup();
  const { svc } = env;
  const v = ok(await svc.handle('p0', { action: 'create', config: spades(['remote', 'remote', 'remote', 'simple']), name: 'Tester A' }));
  ok(await svc.handle('p1', { action: 'join', code: v.code, name: 'Tester B' }));
  ok(await svc.handle('p2', { action: 'join', code: v.code, name: 'Tester C' }));
  for (const id of ['p0', 'p1', 'p2']) ok(await svc.handle(id, { action: 'ready', code: v.code, ready: true }));
  const table = ok(await svc.handle('tv', { action: 'watch', code: v.code, name: 'Living room TV' }));
  return { ...env, code: v.code, table };
}

describe('Spades table screen', () => {
  it('joins as the table: not a player, not counted toward seats, start still waits only for players', async () => {
    const { svc, code, table } = await room();
    expect(table.seat).toBe(TABLE_SEAT);
    expect(table.config.seats).toEqual(['remote', 'remote', 'remote', 'simple']);
    expect(table.members.find((m) => m.seat === TABLE_SEAT)?.name).toBe('Living room TV');
    expect(await svc.handle('tv', { action: 'start', code })).toMatchObject({ ok: false, error: 'Only the host can start the game.' });
    const s = ok(await svc.handle('p0', { action: 'start', code }));
    expect(s.phase).toBe('playing');
  });

  it('table and spectator views show every hand face down; each player view shows only its own hand', async () => {
    const { svc, store, code } = await room();
    const spectator = ok(await svc.handle('watcher', { action: 'watch', code, name: 'Spectator' }));
    expect(spectator.seat).toBe(TABLE_SEAT + 1);
    ok(await svc.handle('p0', { action: 'start', code }));
    const table = ok(await svc.handle('tv', { action: 'view', code }));
    for (const v of [table, ok(await svc.handle('watcher', { action: 'view', code }))]) {
      expect(hands(v).map(faceUp)).toEqual([0, 0, 0, 0]);
      expect(hands(v).map((h) => h.length)).toEqual([13, 13, 13, 13]);
      expect((v.game as SpadesState).seed).toBe(0);
    }
    for (const [user, seat] of [['p0', 0], ['p1', 1], ['p2', 2]] as const) {
      const v = ok(await svc.handle(user, { action: 'view', code }));
      expect(v.seat).toBe(seat);
      expect(hands(v).map(faceUp)).toEqual([0, 1, 2, 3].map((i) => (i === seat ? 13 : 0)));
    }
    // What the database holds for each seat (what Realtime would push) matches.
    expect(hands(store.views.get(`${code}:${TABLE_SEAT}`)!).map(faceUp)).toEqual([0, 0, 0, 0]);
    expect(hands(store.views.get(`${code}:1`)!).map(faceUp)).toEqual([0, 13, 0, 0]);
  });

  it('the table never plays, never saves stats, and stays face down through a whole game', async () => {
    const { svc, code, clock } = await room();
    let v = ok(await svc.handle('p0', { action: 'start', code }));
    const rules = ONLINE_GAMES.spades.rules;
    expect(await svc.handle('tv', { action: 'move', code, version: v.version, move: rules.legalMoves(v.game, v.turnSeat!)[0] })).toMatchObject({ ok: false, error: expect.stringContaining('table screen') });
    expect(await svc.handle('tv', { action: 'lockin', code, pin: '1234' })).toMatchObject({ ok: false });
    expect(await svc.handle('tv', { action: 'switch', code, config: { game: 'morris' } })).toMatchObject({ ok: false });
    const users = ['p0', 'p1', 'p2'];
    for (let n = 0; n < 4000 && v.phase === 'playing'; n++) {
      clock.advance(COMPUTER_DELAY_MS + 1600);
      const seat = v.turnSeat;
      if (seat !== null && seat < 3) {
        const mine = ok(await svc.handle(users[seat]!, { action: 'view', code }));
        v = ok(await svc.handle(users[seat]!, { action: 'move', code, version: mine.version, move: rules.legalMoves(mine.game, seat)[0] }));
      } else v = ok(await svc.handle('p0', { action: 'step', code }));
      if (n % 50 === 0 && v.phase === 'playing') {
        const t = ok(await svc.handle('tv', { action: 'view', code }));
        expect(hands(t).every((h) => faceUp(h) === 0)).toBe(true);
      }
    }
    expect(v.phase).toBe('over');
  });

  it('reconnect: table and players get the same seat back; watch again does not add a seat', async () => {
    const { svc, code } = await room();
    ok(await svc.handle('p0', { action: 'start', code }));
    const again = ok(await svc.handle('tv', { action: 'watch', code, name: 'Renamed' }));
    expect(again.seat).toBe(TABLE_SEAT);
    expect(again.members.filter((m) => m.seat >= TABLE_SEAT)).toHaveLength(1);
    // A player who reloads and taps the table button keeps their seat and hand.
    const p1 = ok(await svc.handle('p1', { action: 'watch', code, name: 'Tester B' }));
    expect(p1.seat).toBe(1);
    expect(faceUp(hands(p1)[1]!)).toBe(13);
    // Joining mid-game as a player is refused; as a spectator it is fine.
    expect(await svc.handle('late', { action: 'join', code, name: 'Late' })).toMatchObject({ ok: false });
    expect(ok(await svc.handle('late', { action: 'watch', code, name: 'Late' })).seat).toBe(TABLE_SEAT + 1);
  });

  it('only games with a shared table accept table screens; switching away drops them', async () => {
    const { svc } = setup();
    const m = ok(await svc.handle('a', { action: 'create', config: { game: 'gofish', seats: ['remote', 'remote'], profiles: [0, 1].map(defaultProfile), timerOn: true }, name: 'A' }));
    expect(await svc.handle('tv', { action: 'watch', code: m.code, name: 'TV' })).toMatchObject({ ok: false, error: expect.stringContaining('no table screen') });

    const s = ok(await svc.handle('h', { action: 'create', config: spades(['remote', 'remote', 'simple', 'simple']), name: 'H' }));
    ok(await svc.handle('g', { action: 'join', code: s.code, name: 'G' }));
    ok(await svc.handle('tv', { action: 'watch', code: s.code, name: 'TV' }));
    // Switching between table games keeps the table; switching away drops it.
    const back = ok(await svc.handle('h', { action: 'switch', code: s.code, config: { game: 'spades' } }));
    expect(back.members.filter((x) => x.seat >= TABLE_SEAT)).toHaveLength(1);
    const sw = ok(await svc.handle('h', { action: 'switch', code: s.code, config: { game: 'morris' } }));
    expect(sw.members.map((x) => x.seat).sort()).toEqual([0, 1]);
    expect(await svc.handle('tv', { action: 'view', code: s.code })).toMatchObject({ ok: false });
  });

  it('caps table screens per room', async () => {
    const { svc, code } = await room();
    for (let i = 1; i < 4; i++) ok(await svc.handle(`w${i}`, { action: 'watch', code, name: `W${i}` }));
    expect(await svc.handle('w9', { action: 'watch', code, name: 'W9' })).toMatchObject({ ok: false, error: expect.stringContaining('most table screens') });
  });
});

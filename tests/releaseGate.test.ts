/**
 * Release-gate simulations of two devices against the room referee (in-memory
 * store, synthetic users): duplicate taps, simultaneous answers, a dropped
 * phone that times out and reconnects. The real Supabase/Realtime path and
 * real phones are still a manual staging check (see docs/handoff.md).
 */
import { describe, expect, it } from 'vitest';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import { ONLINE_GAMES } from '../src/online/registry';
import type { RoomConfig, RoomResponse, SeatView } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';
import type { ThinkState } from '../src/games/thinktwice/rules';

function setup() {
  let t = 5_000_000;
  const store = memoryStore();
  const svc = createRoomService(store, { now: () => t, rng: seededRng(21) });
  return { svc, store, advance: (ms: number) => (t += ms) };
}
const ok = (r: RoomResponse): SeatView => {
  if (!r.ok) throw new Error(r.error);
  return r.view;
};
const cfg = (game: RoomConfig['game'], seats: RoomConfig['seats'], timerOn = true): RoomConfig => ({ game, seats, profiles: seats.map((_, i) => defaultProfile(i)), timerOn });

async function twoPhones(game: RoomConfig['game'], timerOn = true) {
  const env = setup();
  const v = ok(await env.svc.handle('phone-a', { action: 'create', config: cfg(game, ['remote', 'remote'], timerOn), name: 'Tester A' }));
  ok(await env.svc.handle('phone-b', { action: 'join', code: v.code, name: 'Tester B' }));
  ok(await env.svc.handle('phone-a', { action: 'ready', code: v.code, ready: true }));
  ok(await env.svc.handle('phone-b', { action: 'ready', code: v.code, ready: true }));
  const s = ok(await env.svc.handle('phone-a', { action: 'start', code: v.code }));
  return { ...env, code: v.code, start: s };
}

describe('release gate: two devices', () => {
  it('a double tap applies one move; the repeat is refused as stale', async () => {
    const { svc, code, start } = await twoPhones('four');
    const move = ONLINE_GAMES.four.rules.legalMoves(start.game, start.turnSeat!)[0];
    const who = start.turnSeat === 0 ? 'phone-a' : 'phone-b';
    const [a, b] = await Promise.all([
      svc.handle(who, { action: 'move', code, version: start.version, move }),
      svc.handle(who, { action: 'move', code, version: start.version, move }),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect([a, b].find((r) => !r.ok)).toMatchObject({ error: 'stale' });
    const after = ok(await svc.handle('phone-b', { action: 'view', code }));
    expect(after.version).toBe(start.version + 1);
    expect(after.turnSeat).not.toBe(start.turnSeat);
  });

  it('simultaneous answers: a repeated right answer scores once; a late answer for an old puzzle is refused', async () => {
    const { svc, code, start } = await twoPhones('thinktwice');
    const s0 = start.game as ThinkState;
    const answer = ONLINE_GAMES.thinktwice.rules.legalMoves(start.game, 0).find((m: { kind: string }) => m.kind === 'answer');
    const r = await Promise.all([0, 1, 2].map(() => svc.handle('phone-a', { action: 'move', code, version: start.version, move: answer })));
    expect(r.filter((x) => x.ok).length).toBeGreaterThanOrEqual(1);
    const v = ok(await svc.handle('phone-a', { action: 'view', code }));
    const s = v.game as ThinkState;
    expect(s.scores[0]).toBeGreaterThan(0);
    expect(s.scores[1]).toBe(0);
    // Scored for one puzzle only (100, 200 or 300 points), never twice.
    expect([100, 200, 300]).toContain(s.scores[0]);
    expect(r.filter((x) => !x.ok).every((x) => !x.ok && /moved on|not your turn|not allowed/i.test(x.error))).toBe(true);
    // Phone B answers the puzzle that was already solved: refused, nothing changes.
    const late = await svc.handle('phone-b', { action: 'move', code, version: start.version, move: { kind: 'answer', text: 'x', at: s0.idx } });
    expect(late.ok).toBe(false);
    expect((ok(await svc.handle('phone-b', { action: 'view', code })).game as ThinkState).scores).toEqual(s.scores);
  });

  it('a dropped phone times out only after its deadline, then reconnects to the same seat and current state', async () => {
    const { svc, code, start, advance } = await twoPhones('four');
    const idle = start.turnSeat === 0 ? 'phone-a' : 'phone-b';
    const other = idle === 'phone-a' ? 'phone-b' : 'phone-a';
    // The other phone nudges the server (as the app does) before the deadline: nothing happens.
    advance(5_000);
    expect(ok(await svc.handle(other, { action: 'tick', code })).version).toBe(start.version);
    advance(30_000);
    const timedOut = ok(await svc.handle(other, { action: 'tick', code }));
    expect(timedOut.version).toBeGreaterThan(start.version);
    expect(timedOut.turnSeat).not.toBe(start.turnSeat);
    // The dropped phone comes back (reload): same seat, current version, can play on.
    const back = ok(await svc.handle(idle, { action: 'join', code, name: 'Tester A' }));
    expect(back.seat).toBe(start.turnSeat);
    expect(back.version).toBe(timedOut.version);
    expect(back.phase).toBe('playing');
  });

  it('timer off: no one is timed out however long a phone is away', async () => {
    const { svc, code, start, advance } = await twoPhones('four', false);
    advance(60 * 60_000);
    const v = ok(await svc.handle('phone-a', { action: 'tick', code }));
    expect(v.version).toBe(start.version);
    expect(v.turnSeat).toBe(start.turnSeat);
  });

  it('any member can take the room back to the lobby and start again (the Play again button is host-only in the app)', async () => {
    const { svc, code } = await twoPhones('four');
    const r = await svc.handle('phone-b', { action: 'lobby', code });
    expect(ok(r).phase).toBe('lobby');
    ok(await svc.handle('phone-a', { action: 'ready', code, ready: true }));
    ok(await svc.handle('phone-b', { action: 'ready', code, ready: true }));
    expect(ok(await svc.handle('phone-a', { action: 'start', code })).phase).toBe('playing');
  });
});

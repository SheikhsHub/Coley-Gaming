// @vitest-environment jsdom
/**
 * I Declare War in a room, against the real referee (in-memory store,
 * synthetic users, stacked deck): a reconnect mid-deal resumes the deal, a
 * burst of taps sends one reveal, and face-down ranks never reach a phone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { RoomRequest, SeatView } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';
import { seatControllers } from '../src/online/useOnlineGame';

const deck = [['7S', '2H', '3H', '4H', 'AS', '5C'], ['7C', '2D', '3D', '4D', 'KD', '6C']];
vi.mock('../src/games/war/rules', async (orig) => {
  const m = await orig<typeof import('../src/games/war/rules')>();
  return { ...m, warRules: { ...m.warRules, setup: (n: number, o: never, r: never) => ({ ...m.warRules.setup(n, o, r), piles: deck.map((p) => [...p]) }) } };
});
const { createRoomService, memoryStore } = await import('../server/rooms');
const { seededRng } = await import('../src/engine/rng');
const { warDealPause } = await import('../src/games/war/rules');
const svc = createRoomService(memoryStore(), { now: () => Date.now(), rng: seededRng(5) });
let as = 'p0';
const moves: RoomRequest[] = [];
vi.mock('../src/online/client', () => ({
  onlineAvailable: true,
  roomCall: (req: RoomRequest) => {
    if (req.action === 'move') moves.push(req);
    return svc.handle(as, req as never);
  },
  watchSeat: async () => () => {},
}));
const { WarScreen, resetWarDeal, DEAL_MS } = await import('../src/games/war/WarScreen');

async function call(user: string, req: RoomRequest): Promise<SeatView> {
  const r = await svc.handle(user, req as never);
  if (!r.ok) throw new Error(r.error);
  return r.view;
}
async function tiedRoom() {
  const seats = ['remote', 'remote'] as const;
  const v = await call('p0', { action: 'create', config: { game: 'war', seats: [...seats], profiles: seats.map((_, i) => defaultProfile(i)), timerOn: false }, name: 'Tester A' });
  await call('p1', { action: 'join', code: v.code, name: 'Tester B' });
  await call('p0', { action: 'ready', code: v.code, ready: true });
  await call('p1', { action: 'ready', code: v.code, ready: true });
  let s = await call('p0', { action: 'start', code: v.code });
  s = await call('p0', { action: 'move', code: v.code, version: s.version, move: { kind: 'flip' } });
  await call('p1', { action: 'move', code: v.code, version: s.version, move: { kind: 'flip' } });
  return v.code;
}
function mount(view: SeatView, user: string) {
  as = user;
  return render(<WarScreen profiles={view.config.profiles} seats={seatControllers(view.config)} timerOn={false} turnSeconds={10} onExit={() => {}} length="full" online={{ code: view.code, mySeat: view.seat, initial: view }} />);
}
const downs = () => [...document.querySelectorAll('.wr-down')].map((e) => e.querySelectorAll('.wr-down-card').length);
async function wait(ms: number) {
  for (let t = 0; t < ms; t += 50) await act(async () => void vi.advanceTimersByTime(Math.min(50, ms - t)));
}

beforeEach(() => {
  vi.useFakeTimers();
  resetWarDeal();
  moves.length = 0;
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('I Declare War in a room', () => {
  it('the room waits for the whole deal after a tie', () => {
    expect(warDealPause(2)).toBeGreaterThanOrEqual(6 * DEAL_MS);
    expect(warDealPause(4)).toBeGreaterThanOrEqual(12 * DEAL_MS);
  });

  it('face-down cards and pile order never reach a phone', async () => {
    const code = await tiedRoom();
    const v = await call('p0', { action: 'view', code });
    const g = v.game as { piles: string[][]; pot: string[]; wars: number };
    expect(g.wars).toBe(1);
    expect(JSON.stringify(g.piles)).not.toMatch(/[2-9TJQKA][SHDC]/);
    expect(JSON.stringify(g.pot)).not.toMatch(/[2-9TJQKA][SHDC]/);
  });

  it('a reconnect mid-deal resumes instead of dealing again, and a burst of taps sends one reveal', async () => {
    const code = await tiedRoom();
    await act(async () => void mount(await call('p0', { action: 'view', code }), 'p0'));
    await wait(DEAL_MS * 3);
    expect(downs()).toEqual([2, 1]);
    cleanup();
    await act(async () => void mount(await call('p0', { action: 'view', code }), 'p0'));
    expect(downs()).toEqual([2, 1]);
    await wait(DEAL_MS * 3);
    expect(downs()).toEqual([3, 3]);
    const b = document.querySelector<HTMLButtonElement>('.wr-btn')!;
    expect(b.textContent).toMatch(/tap to reveal card 4/);
    await act(async () => {
      fireEvent.click(b);
      fireEvent.click(b);
      fireEvent.click(b);
    });
    expect(moves).toHaveLength(1);
    const after = await call('p0', { action: 'view', code });
    const g = after.game as { piles: string[][]; up: (string | null)[] };
    expect(g.piles[0]).toHaveLength(1);
    expect(g.up[0]).toBe('AS');
  });
});

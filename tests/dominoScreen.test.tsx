// @vitest-environment jsdom
/**
 * Dominoes screens against the real room referee (in-memory store, synthetic
 * users): each phone shows only its own tiles, a tile is picked before its
 * end is chosen, and slam counts survive a reconnect.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import type { RoomRequest, SeatView } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';
import { seatControllers } from '../src/online/useOnlineGame';
import { legalMoves, pips, type DominoState } from '../src/games/dominoes/rules';

const svc = createRoomService(memoryStore(), { now: () => Date.now(), rng: seededRng(11) });
let as = 'p0';
vi.mock('../src/online/client', () => ({
  onlineAvailable: true,
  roomCall: (req: RoomRequest) => svc.handle(as, req as never),
  watchSeat: async () => () => {},
}));
const { DominoScreen } = await import('../src/games/dominoes/DominoScreen');

afterEach(cleanup);

async function call(user: string, req: RoomRequest): Promise<SeatView> {
  const r = await svc.handle(user, req as never);
  if (!r.ok) throw new Error(r.error);
  return r.view;
}

async function startedRoom() {
  const seats = ['remote', 'remote'] as const;
  const v = await call('p0', { action: 'create', config: { game: 'dominoes', seats: [...seats], profiles: seats.map((_, i) => defaultProfile(i)), timerOn: false }, name: 'Tester A' });
  await call('p1', { action: 'join', code: v.code, name: 'Tester B' });
  await call('p0', { action: 'ready', code: v.code, ready: true });
  await call('p1', { action: 'ready', code: v.code, ready: true });
  await call('p0', { action: 'start', code: v.code });
  return v.code;
}

function mount(view: SeatView, user: string) {
  as = user;
  return render(<DominoScreen profiles={view.config.profiles} seats={seatControllers(view.config)} timerOn={false} turnSeconds={20} target={6} onExit={() => {}} online={{ code: view.code, mySeat: view.seat, initial: view }} />);
}

const faceUp = () => [...document.querySelectorAll('.dm-tile[role=img]')].map((e) => e.getAttribute('aria-label'));
const label = (t: string) => pips(t).join(' and ');

describe('Dominoes on two phones', () => {
  it('each phone shows its own seven tiles face up and the other hand only as a count', async () => {
    const code = await startedRoom();
    for (const [user, other] of [['p0', 'p1'], ['p1', 'p0']] as const) {
      const v = await call(user, { action: 'view', code });
      const mine = (v.game as DominoState).hands[v.seat]!;
      const theirs = (v.game as DominoState).hands[1 - v.seat]!;
      // The server never sends the other hand.
      expect(theirs.every((t) => !/^\d-\d$/.test(t))).toBe(true);
      await act(async () => void mount(v, user));
      expect(faceUp().sort()).toEqual(mine.map(label).sort());
      // The other hand appears only as a count on that player's chip.
      expect(screen.getByLabelText(/7 tiles, hidden/)).toBeTruthy();
      expect(document.querySelectorAll('.dm-tile[role=img]')).toHaveLength(mine.length);
      void other;
      cleanup();
    }
  });

  it('picking a tile only selects it; the player then chooses the end, and the active seat is labelled', async () => {
    const code = await startedRoom();
    let v = await call('p0', { action: 'view', code });
    const g = v.game as DominoState;
    const opener = g.turn === v.seat ? 'p0' : 'p1';
    v = await call(opener, { action: 'view', code });
    await act(async () => void mount(v, opener));
    expect(screen.getByText(/▶ Your turn/)).toBeTruthy();
    const tile = (v.game as DominoState).mustOpen!;
    fireEvent.click(screen.getByRole('button', { name: `Pick ${label(tile)}` }));
    expect(((await call(opener, { action: 'view', code })).game as DominoState).line).toHaveLength(0); // not played yet
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: `Play ${pips(tile).join('–')}` })));
    expect(((await call(opener, { action: 'view', code })).game as DominoState).line).toHaveLength(1);
    cleanup();

    // The next player: each playable tile offers exactly its legal ends, never playing on its own.
    const next = opener === 'p0' ? 'p1' : 'p0';
    v = await call(next, { action: 'view', code });
    const s = v.game as DominoState;
    await act(async () => void mount(v, next));
    const moves = legalMoves(s, v.seat);
    if (moves.length) {
      const t = moves[0]!.tile;
      fireEvent.click(screen.getByRole('button', { name: `Pick ${label(t)}` }));
      const endButtons = screen.getAllByRole('button', { name: /^(← Play Left|Play Right) \(/ });
      expect(endButtons).toHaveLength(moves.filter((m) => m.tile === t).length);
      // Only the legal ends light up on the table.
      expect(document.querySelectorAll('.dm-endpick')).toHaveLength(moves.filter((m) => m.tile === t).length);
      expect(((await call(next, { action: 'view', code })).game as DominoState).line).toHaveLength(1);
    }
  });

  it('slams: two each per match, counted on the server, and still right after a reconnect', async () => {
    const code = await startedRoom();
    let v = await call('p0', { action: 'view', code });
    const opener = (v.game as DominoState).turn === v.seat ? 'p0' : 'p1';
    v = await call(opener, { action: 'view', code });
    await call(opener, { action: 'move', code, version: v.version, move: { tile: (v.game as DominoState).mustOpen!, end: 'R', slam: true } } as RoomRequest);
    // Reconnect: joining again returns the same seat and the same counts.
    const back = await call(opener, { action: 'join', code, name: 'Tester' });
    expect(back.seat).toBe(v.seat);
    expect((back.game as DominoState).slams[v.seat]).toBe(1);
    expect((back.game as DominoState).slams[1 - v.seat]).toBe(2);
    await act(async () => void mount(back, opener));
    expect(screen.getByText(/1 slam left/)).toBeTruthy();
    expect(screen.getByLabelText(/2 slams left/)).toBeTruthy();
  });
});

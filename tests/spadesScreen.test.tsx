// @vitest-environment jsdom
/**
 * Spades screens against the real room referee (in-memory store, synthetic
 * users): the table screen shows no card faces, each phone shows only its own
 * hand, and one device never deals for two or more people.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import type { RoomRequest, SeatView } from '../src/online/protocol';
import { TABLE_SEAT } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';
import { seatControllers } from '../src/online/useOnlineGame';
import { cardName, type SpadesState } from '../src/games/spades/rules';

const svc = createRoomService(memoryStore(), { now: () => Date.now(), rng: seededRng(5) });
let as = 'p0';
vi.mock('../src/online/client', () => ({
  onlineAvailable: true,
  roomCall: (req: RoomRequest) => svc.handle(as, req as never),
  watchSeat: async () => () => {},
}));
const { SpadesScreen } = await import('../src/games/spades/SpadesScreen');

afterEach(cleanup);

async function call(user: string, req: RoomRequest): Promise<SeatView> {
  const r = await svc.handle(user, req as never);
  if (!r.ok) throw new Error(r.error);
  return r.view;
}

async function startedRoom() {
  const seats = ['remote', 'remote', 'simple', 'simple'] as const;
  const v = await call('p0', { action: 'create', config: { game: 'spades', seats: [...seats], profiles: seats.map((_, i) => defaultProfile(i)), timerOn: false }, name: 'Tester A' });
  await call('p1', { action: 'join', code: v.code, name: 'Tester B' });
  await call('tv', { action: 'watch', code: v.code, name: 'Table screen' });
  await call('p0', { action: 'ready', code: v.code, ready: true });
  await call('p1', { action: 'ready', code: v.code, ready: true });
  await call('p0', { action: 'start', code: v.code });
  return v.code;
}

function mount(view: SeatView, user: string) {
  as = user;
  return render(
    <SpadesScreen profiles={view.config.profiles} seats={seatControllers(view.config)} timerOn={false} turnSeconds={15} settings={{}} onExit={() => {}} online={{ code: view.code, mySeat: view.seat, initial: view }} />,
  );
}

const faces = () => [...document.querySelectorAll('.sp-card:not(.back)[aria-label]')].map((e) => e.getAttribute('aria-label'));

describe('Spades views', () => {
  it('table screen: no hand, no bid buttons, no card faces, only backs and counts', async () => {
    const code = await startedRoom();
    const table = await call('tv', { action: 'view', code });
    expect(table.seat).toBe(TABLE_SEAT);
    await act(async () => void mount(table, 'tv'));
    expect(screen.getByRole('heading', { name: 'Spades · table' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Your hand' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Bid' })).toBeNull();
    expect(screen.getByText(/cards stay on their own phones/)).toBeTruthy();
    expect(faces()).toEqual([]); // no trick yet, and never a hand
    expect(screen.getAllByLabelText('13 cards')).toHaveLength(4);
  });

  it('player phone: own 13 cards face up, partner and opponents face down', async () => {
    const code = await startedRoom();
    const mine = await call('p1', { action: 'view', code });
    const real = (await call('p1', { action: 'view', code })).game as SpadesState;
    await act(async () => void mount(mine, 'p1'));
    const hand = screen.getByRole('group', { name: 'Your hand' });
    expect(hand.querySelectorAll('[role="img"]')).toHaveLength(13);
    expect(faces().sort()).toEqual(real.hands[1]!.map(cardName).sort());
    expect(screen.getAllByLabelText('13 cards')).toHaveLength(3);
  });

  it('one device, two people: refuses to deal and points to a room', async () => {
    as = 'local';
    const profiles = [0, 1, 2, 3].map(defaultProfile);
    render(
      <SpadesScreen profiles={profiles} seats={[{ kind: 'human' }, { kind: 'human' }, { kind: 'computer', level: 'simple' }, { kind: 'computer', level: 'simple' }]} timerOn={false} turnSeconds={15} settings={{}} onExit={() => {}} />,
    );
    expect(screen.getByRole('heading', { name: 'Each player needs their own phone' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Your hand' })).toBeNull();
    expect(faces()).toEqual([]);
    expect(screen.queryByText(/show my cards/i)).toBeNull();
  });

  it('solo practice on one device still deals your hand', () => {
    const profiles = [0, 1, 2, 3].map(defaultProfile);
    render(
      <SpadesScreen profiles={profiles} seats={[{ kind: 'human' }, { kind: 'computer', level: 'simple' }, { kind: 'computer', level: 'simple' }, { kind: 'computer', level: 'simple' }]} timerOn={false} turnSeconds={15} settings={{}} seed={3} onExit={() => {}} />,
    );
    expect(screen.getByRole('group', { name: 'Your hand' }).querySelectorAll('[role="img"]')).toHaveLength(13);
  });
});

describe('Spades setup', () => {
  it('one person: solo practice on this device; two people: room only', async () => {
    const { Setup } = await import('../src/ui/Setup');
    const { gameById } = await import('../src/games/catalog');
    const { fireEvent } = await import('@testing-library/react');
    const started: unknown[] = [];
    render(<Setup game={gameById('spades')!} onBack={() => {}} onStart={(r) => started.push(r)} onCreateRoom={async () => null} />);
    const solo = screen.getByRole('button', { name: 'Solo practice on this device' }) as HTMLButtonElement;
    expect(solo.disabled).toBe(false);
    expect(screen.queryByRole('button', { name: 'Play on this screen' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Seat 2 player'), { target: { value: 'human' } });
    expect(solo.disabled).toBe(true);
    expect(screen.getByText(/each play on their own phone/)).toBeTruthy();
    fireEvent.click(solo);
    expect(started).toHaveLength(0);
    expect((screen.getByRole('button', { name: 'Create room' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('other games keep Play on this screen', async () => {
    const { Setup } = await import('../src/ui/Setup');
    const { gameById } = await import('../src/games/catalog');
    render(<Setup game={gameById('morris')!} onBack={() => {}} onStart={() => {}} />);
    expect(screen.getByRole('button', { name: 'Play on this screen' })).toBeTruthy();
  });
});

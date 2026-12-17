// @vitest-environment jsdom
/**
 * Room-first flow through the real screens, against the in-memory room
 * referee with synthetic users: create a room from the lobby, join by link
 * before any game is picked, host-only pick and start, unfit games explained,
 * and a reload rejoining the same seat.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import type { RoomRequest } from '../src/online/protocol';

const svc = createRoomService(memoryStore(), { now: () => Date.now(), rng: seededRng(9) });
let as = 'host';
vi.mock('../src/online/client', () => ({
  onlineAvailable: true,
  localFixtureMode: false,
  roomCall: (req: RoomRequest) => svc.handle(as, req as never),
  watchSeat: async () => () => {},
}));
const { App } = await import('../src/ui/App');

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

/** One device: a fresh App for this synthetic user, optionally opened from a link. */
async function device(user: string, url = '/') {
  as = user;
  window.history.replaceState(null, '', url);
  await act(async () => void render(<App />));
}

async function hostCreatesRoom(): Promise<string> {
  await device('host');
  fireEvent.click(screen.getByRole('button', { name: 'Create a room' }));
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Tester A' } });
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Host room' })));
  const code = screen.getByRole('region', { name: 'Room code' }).querySelector('strong')!.textContent!;
  expect(code).toMatch(/^[A-Z0-9]{5}$/);
  return code;
}

describe('room-first screens', () => {
  it('the lobby creates a room with a code at once; the host must pick before starting', async () => {
    await hostCreatesRoom();
    expect(screen.getByText('No game yet. Share the code, then pick a game when everyone is in.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pick a game' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Share link' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Start game|Waiting for/ })).toBeNull();
  });

  it('a friend joins from the link before a game is picked and cannot pick or start', async () => {
    const code = await hostCreatesRoom();
    cleanup();
    await device('guest', `/?room=${code}`);
    expect((screen.getByLabelText('Room code') as HTMLInputElement).value).toBe(code);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Tester B' } });
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Accept Invite/ })));
    expect(screen.getByText('No game yet. Tester A picks the game.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Waiting for Tester A to pick a game.');
    expect(screen.queryByRole('button', { name: /Pick/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Start game/ })).toBeNull();
  });

  it('the picker marks games that do not fit, says why, and keeps everyone; then only the host can start', async () => {
    const code = await hostCreatesRoom();
    for (const g of ['g1', 'g2']) await svc.handle(g, { action: 'join', code, name: g });
    cleanup(); // live updates are stubbed here, so reload the host's screen to see the joins
    await device('host');
    fireEvent.click(screen.getByRole('button', { name: 'Pick a game' }));
    const dialog = screen.getByRole('dialog', { name: 'Pick a game' });
    expect(dialog.textContent).toContain('3 people in the room.');
    // Games that don't fit are tucked into one line with their player counts, not mixed into the list.
    expect(dialog.querySelector('.gp-unfit')!.textContent).toContain('Not for 3 people');
    expect(dialog.querySelector('.gp-unfit')!.textContent).toContain('Murder Mystery · 4–8 players');
    expect(screen.queryByRole('button', { name: /^Murder Mystery/ })).toBeNull();
    expect((screen.getByRole('button', { name: 'Tap a game above' }) as HTMLButtonElement).disabled).toBe(true);
    // Picking a flagship game opens its setup page and lets the host confirm.
    expect(screen.getAllByRole('button', { name: /^Sketch It/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Sketch It/ }));
    expect(screen.getByRole('button', { name: '‹ All games' })).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Choose/ })));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Sketch It' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rules' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hit Ready' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Waiting for everyone to hit Ready' }) as HTMLButtonElement).disabled).toBe(true);
    // Everyone is still in the room, and a guest's start is refused by the server.
    const view = await svc.handle('g1', { action: 'view', code });
    expect(view.ok && view.view.members.length).toBe(3);
    expect(await svc.handle('g1', { action: 'start', code })).toMatchObject({ ok: false, error: 'Only the host can start the game.' });
  });

  it('a reload rejoins the same room and seat before a game is picked', async () => {
    const code = await hostCreatesRoom();
    cleanup();
    await device('host'); // reload: the saved room resumes on its own
    expect(screen.getByRole('region', { name: 'Room code' }).querySelector('strong')!.textContent).toBe(code);
    expect(screen.getByRole('button', { name: 'Pick a game' })).toBeTruthy();
  });
});

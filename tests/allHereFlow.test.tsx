// @vitest-environment jsdom
/**
 * All Here (Variant B) front-end verification: branding, red Spades SVG outline,
 * join-first entry layout, hideable Sketch It prompt, and local offline room
 * fixtures covering create, join, invite, pick game, first move, and rematch.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Lobby } from '../src/ui/Lobby';
import { RoomEntry } from '../src/ui/RoomScreen';
import { SketchRoomScreen } from '../src/games/sketch/SketchRoomScreen';
import { buildFixture, DEMO_ROOM_CODE, localRoomCall } from '../src/online/localRooms';
import { seatControllers } from '../src/online/useOnlineGame';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('All Here (Variant B) UI & local fixtures', () => {
  it('brands the visible shell All Here with the hero room controls, final table mark, Sketch It featured, and Double Take as the Daily Puzzle under it', () => {
    render(<Lobby onPick={() => {}} onCreateRoom={() => {}} onJoin={() => {}} onStats={() => {}} />);
    expect(screen.getByRole('heading', { name: 'All Here' })).toBeTruthy();
    expect(screen.queryByText(/Porchlight/i)).toBeNull();
    expect(document.querySelector('.lobby-brand svg rect[width="390"]')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Pull Up A Chair.' })).toBeTruthy();
    expect(screen.getByText('One screen or every phone. No login.')).toBeTruthy();
    expect(screen.queryByText(/Gather around one screen/)).toBeNull();
    expect(screen.queryByText(/Room-first play/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Daily Dash.*Set the Table/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Create a room/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Join a room/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Player stats/ })).toBeTruthy();
    const featured = document.querySelector('.tile.featured');
    expect(featured?.textContent).toContain('Sketch It');
    // Double Take sits right under it as the Daily Puzzle, with Play until it is solved.
    const daily = document.querySelector('.daily-row-rh');
    expect(daily?.textContent).toContain('Double Take');
    expect(daily?.textContent).toContain('Play');
    expect(featured!.compareDocumentPosition(daily!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('orders You’re Invited above Host when opened from an invite code', () => {
    render(<RoomEntry code={DEMO_ROOM_CODE} hostName="Dad" focusJoin onCreated={() => {}} onJoined={() => {}} onBack={() => {}} />);
    const forms = [...document.querySelectorAll('form[aria-label]')];
    expect(forms.map((f) => f.getAttribute('aria-label'))).toEqual(['You’re Invited', 'Host a new room']);
    expect(screen.getByText('Dad')).toBeTruthy();
    expect((screen.getByLabelText('Room code') as HTMLInputElement).value).toBe(DEMO_ROOM_CODE);
  });

  it('lets the Sketch It drawer hide and show their prompt locally', async () => {
    const fx = await buildFixture('sketch-draw');
    expect(fx?.kind).toBe('room');
    if (fx?.kind !== 'room') return;
    const view = fx.view;
    render(
      <SketchRoomScreen
        profiles={view.config.profiles}
        seats={seatControllers(view.config)}
        timerOn={true}
        variant={view.config.variant}
        online={{ code: view.code, mySeat: view.seat, initial: view }}
        onExit={() => {}}
      />,
    );
    expect(document.querySelector('.sk-theme-bar')?.textContent).toContain('Theme');
    expect(document.querySelector('.sk-prompt-inline')?.textContent).toContain('Prompt');
    const toggle = screen.getByRole('button', { name: 'Hide' });
    const promptBefore = document.querySelector('.sk-promptword')!.textContent!;
    expect(promptBefore).not.toBe('••••••');
    await act(async () => void fireEvent.click(toggle));
    expect(screen.getByRole('button', { name: 'Show' }).getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('.sk-promptword')!.textContent).toBe('••••••');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Show' })));
    expect(document.querySelector('.sk-promptword')!.textContent).toBe(promptBefore);
  });

  it('exercises offline room fixtures end-to-end: create, join, invite, pick game, first move, and rematch', async () => {
    const waiting = await buildFixture('waiting-open');
    expect(waiting?.kind === 'room' && waiting.view.code).toBe(DEMO_ROOM_CODE);

    const queued = await buildFixture('waiting-queued');
    expect(queued?.kind === 'room' && queued.view.config.game).toBe('dominoes');

    const firstMove = await buildFixture('dominoes-first');
    expect(firstMove?.kind === 'room' && firstMove.view.phase).toBe('playing');

    const rematch = await buildFixture('rematch');
    expect(rematch?.kind === 'room' && rematch.view.status.kind).toBe('won');
    if (rematch?.kind === 'room') {
      const again = await localRoomCall({ action: 'start', code: rematch.view.code });
      expect(again.ok && again.view.phase === 'playing' && again.view.status.kind === 'playing').toBe(true);
    }
  });

  it('keeps the Sketch It guesser keyboard usable, shows Done dismiss, and submits guesses cleanly', async () => {
    const fx = await buildFixture('sketch-guess');
    expect(fx?.kind).toBe('room');
    if (!fx || fx.kind !== 'room') return;
    const view = { ...fx.view, deadline: fx.view.serverNow + 45_000 };
    render(
      <SketchRoomScreen
        profiles={view.config.profiles}
        seats={seatControllers(view.config)}
        timerOn={true}
        variant={view.config.variant}
        online={{ code: view.code, mySeat: view.seat, initial: view }}
        onExit={() => {}}
      />,
    );
    const input = screen.getByRole('textbox', { name: 'Your guess' }) as HTMLInputElement;
    expect(input.disabled).toBe(false);
    await act(async () => void fireEvent.focus(input));
    expect(document.querySelector('.sk-dock.typing')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();

    await act(async () => void fireEvent.change(input, { target: { value: 'umbrella' } }));
    const guessBtn = screen.getByRole('button', { name: 'Guess' }) as HTMLButtonElement;
    expect(guessBtn.disabled).toBe(false);
    await act(async () => void fireEvent.submit(input.closest('form')!));
    expect(input.value).toBe('');

    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Done' })));
    expect(document.querySelector('.sk-dock.typing')).toBeNull();
  });
});

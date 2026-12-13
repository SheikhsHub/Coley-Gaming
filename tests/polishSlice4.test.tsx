// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SketchRoomScreen } from '../src/games/sketch/SketchRoomScreen';
import { ClockClashScreen } from '../src/games/clockclash/ClockClashScreen';
import { LowBatteryScreen } from '../src/games/lowbattery/LowBatteryScreen';
import { buildFixture } from '../src/online/localRooms';
import { seatControllers } from '../src/online/useOnlineGame';
import { defaultProfile } from '../src/ui/players';
import type { SeatController } from '../src/engine/session';

afterEach(cleanup);

describe('Priority game polish checks', () => {
  it('Sketch It collapses score and guess history while clock runs and renders native input + immediate feedback for guessers only', async () => {
    const drawFx = await buildFixture('sketch-draw');
    expect(drawFx?.kind).toBe('room');
    if (drawFx?.kind === 'room') {
      const view = drawFx.view;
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
      const scoresDetails = document.querySelector<HTMLDetailsElement>('.sk-scores')!;
      const feedDetails = document.querySelector<HTMLDetailsElement>('.sk-feedpanel')!;
      expect(scoresDetails.open).toBe(false);
      expect(feedDetails.open).toBe(false);
      // Drawer does not get a guess text input
      expect(screen.queryByLabelText('Your guess')).toBeNull();
      cleanup();
    }

    const guessFx = await buildFixture('sketch-guess');
    expect(guessFx?.kind).toBe('room');
    if (guessFx?.kind === 'room') {
      const view = guessFx.view;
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
      const input = screen.getByLabelText('Your guess') as HTMLInputElement;
      expect(input.getAttribute('enterKeyHint') ?? input.enterKeyHint).toBe('send');
      expect(document.querySelector('.sk-instant-fb')).toBeTruthy();
      expect(document.querySelector<HTMLDetailsElement>('.sk-feedpanel')?.open).toBe(false);
    }
  });

  it('Low Battery displays a recognizable phone silhouette when powered on while keeping host/buzzer/phrase controls intact', () => {
    const profiles = [defaultProfile(0), defaultProfile(1)];
    const seats: SeatController[] = [{ kind: 'human' }, { kind: 'human' }];
    render(<LowBatteryScreen profiles={profiles} seats={seats} timerOn={true} turnSeconds={15} rounds={5} level="medium" onExit={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Power on/ }));
    expect(document.querySelector('[data-phone-silhouette="true"]')).toBeTruthy();
    expect(document.querySelector('.lb-speaker')).toBeTruthy();
    expect(document.querySelector('.lb-homebar')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Player 1 buzzed to solve/ })).toBeTruthy();
  });

  it('Clock Clash displays a labeled high-contrast active clock', () => {
    const profiles = [defaultProfile(0), defaultProfile(1)];
    const seats: SeatController[] = [{ kind: 'human' }, { kind: 'human' }];
    render(<ClockClashScreen profiles={profiles} seats={seats} timerOn={true} turnSeconds={30} rounds={3} clock={30} pack="mixed" onExit={() => {}} />);
    expect(document.querySelector('.cc-clock-box.running')).toBeTruthy();
    expect(screen.getByText('ACTIVE CLOCK')).toBeTruthy();
  });
});

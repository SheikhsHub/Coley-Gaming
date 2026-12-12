// @vitest-environment jsdom
/** Hidden Link on a phone: Pass on the left, the three-tile pick on the right, and no tile is ever called out as a trap. */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { HiddenLinkScreen } from '../src/games/hiddenlink/HiddenLinkScreen';
import { defaultProfile } from '../src/ui/players';
import type { SeatController } from '../src/engine/session';

afterEach(cleanup);

const human: SeatController = { kind: 'human' };
function mount() {
  return render(<HiddenLinkScreen profiles={[defaultProfile(0), defaultProfile(1)]} seats={[human, human]} timerOn={false} turnSeconds={90} puzzles={4} onExit={() => {}} />);
}

describe('Hidden Link screen', () => {
  it('shows twelve tiles, Pass first (left) and the pick button last (right); the pick button never passes', async () => {
    await act(async () => void mount());
    expect(document.querySelectorAll('.hl-tile')).toHaveLength(12);
    const bar = document.querySelector('.hl-actions')!;
    const [left, right] = within(bar as HTMLElement).getAllByRole('button');
    expect(left!.textContent).toMatch(/Pass/);
    expect(right!.textContent).toMatch(/Pick Three\s*0\/3/);
    expect((right as HTMLButtonElement).disabled).toBe(true);
    // Tapping where Pass used to be (the right) with no tiles picked does nothing.
    fireEvent.click(right!);
    expect(screen.getByText(/Puzzle 1 of 4/)).toBeTruthy();
    expect(screen.getByText(/pick three that belong together/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/herring|decoy/i);
  });

  it('after everyone passes, the reveal lists the four groups and never names a trap tile', async () => {
    await act(async () => void mount());
    fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
    const card = document.querySelector('.hl-card')!;
    expect(card).toBeTruthy();
    expect(card.querySelectorAll('.hl-solved')).toHaveLength(4);
    expect(document.body.textContent).not.toMatch(/herring|decoy/i);
  });
});

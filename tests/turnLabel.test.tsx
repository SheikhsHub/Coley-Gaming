// @vitest-environment jsdom
/** The shared turn label: gold "Your turn" only on the active player's own device; "Active" everywhere else. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PlayerBar, turnLabel } from '../src/ui/GameChrome';
import { defaultProfile } from '../src/ui/players';
import type { SeatController } from '../src/engine/session';

afterEach(cleanup);
const people: SeatController[] = [{ kind: 'human' }, { kind: 'human' }];
const vsComputer: SeatController[] = [{ kind: 'human' }, { kind: 'computer', level: 'simple' }];
const profiles = [defaultProfile(0), defaultProfile(1)];

describe('turn label', () => {
  it('in a room, only the active player’s own device says "Your turn"', () => {
    expect(turnLabel(1, people, 1)).toBe('Your turn');
    expect(turnLabel(1, people, 0)).toBe('Active');
    render(<PlayerBar profiles={profiles} seats={people} active={1} mySeat={0} />);
    expect(screen.queryByText('Your turn')).toBeNull();
    expect(screen.getByText('Active').closest('li')!.getAttribute('aria-current')).toBe('step');
    cleanup();
    render(<PlayerBar profiles={profiles} seats={people} active={1} mySeat={1} />);
    expect(screen.getByText('Your turn')).toBeTruthy();
  });

  it('on one screen a person gets "Your turn" and a computer "Active"; exactly one label shows', () => {
    expect(turnLabel(0, vsComputer)).toBe('Your turn');
    expect(turnLabel(1, vsComputer)).toBe('Active');
    render(<PlayerBar profiles={profiles} seats={vsComputer} active={1} />);
    expect(document.querySelectorAll('.chip-turn')).toHaveLength(1);
    expect(document.querySelector('.player-chip.active')!.textContent).toMatch(/Active/);
  });

  it('shows no label when nobody is active', () => {
    render(<PlayerBar profiles={profiles} seats={people} active={null} />);
    expect(document.querySelectorAll('.chip-turn')).toHaveLength(0);
  });
});

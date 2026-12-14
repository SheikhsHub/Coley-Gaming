// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { WarPlaytest } from '../src/games/hold/WarPlaytest';

afterEach(cleanup);

describe('WarPlaytest and Hold or Release UI', () => {
  it('defaults to 4 players and 10 rounds, supports Quick 7; two players only from the retired War link', () => {
    render(<WarPlaytest onExit={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Hold or Play' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '4 players' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Standard · 10' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Quick · 7' }));
    expect(screen.getByRole('button', { name: 'Quick · 7' }).getAttribute('aria-pressed')).toBe('true');

    expect(screen.queryByRole('button', { name: '2 players' })).toBeNull();
    cleanup();
    render(<WarPlaytest onExit={() => {}} fromWar />);
    expect(screen.getByRole('heading', { name: 'I Declare War' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start I Declare War' }));
    expect(screen.getByRole('heading', { name: 'I Declare War' })).toBeTruthy();
  });

  it('keeps hands private behind handoff screens, locks cards face down, reveals, and transfers pile', () => {
    render(<WarPlaytest onExit={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '3 players' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quick · 7' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start Hold or Play' }));

    // Skip face-down deal
    fireEvent.click(screen.getByRole('button', { name: 'Skip deal' }));

    // Prep phase for 3 players: privacy handoff first, never showing card faces until Show my hand
    for (let seat = 1; seat <= 3; seat++) {
      expect(screen.getByText(`Pass to Player ${seat}`)).toBeTruthy();
      expect(document.querySelector('[data-privacy-curtain="true"]')).toBeTruthy();
      expect(document.querySelectorAll('.hp-hand .sp-card')).toHaveLength(0);
      fireEvent.click(screen.getByRole('button', { name: 'Show my hand' }));
      expect(document.querySelectorAll('.hp-hand .sp-card')).toHaveLength(13);
      fireEvent.click(screen.getByRole('button', { name: 'Ready' }));
    }

    // Round 1 private picks: privacy curtain before every hand
    for (let seat = 1; seat <= 3; seat++) {
      expect(screen.getByText(`Pass to Player ${seat}`)).toBeTruthy();
      expect(document.querySelectorAll('.hp-hand .sp-card')).toHaveLength(0);
      fireEvent.click(screen.getByRole('button', { name: 'Show my hand' }));
      const hand = within(screen.getByRole('group', { name: 'Your private hand' }));
      const card = seat === 1
        ? hand.getByRole('button', { name: /joker/i })
        : hand.getAllByRole('button').find((button) => !/joker/i.test(button.getAttribute('aria-label') ?? ''))!;
      fireEvent.click(card);
      const lockBtn = screen.getByRole('button', { name: /^Lock / });
      act(() => void fireEvent.click(lockBtn));
    }

    // Group reveal screen with locked design cues and zero revealed faces yet
    expect(screen.getByText('All cards are in')).toBeTruthy();
    expect(document.querySelectorAll('.hp-lock-seal')).toHaveLength(3);
    expect(document.querySelectorAll('.hp-table .sp-card:not(.back)')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Reveal cards' }));
    expect(document.querySelectorAll('.hp-table .sp-card:not(.back)')).toHaveLength(3);
    expect(screen.getByText('3 cards waiting to bank or press')).toBeTruthy();
    expect(screen.getAllByText('0 banked')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Bank 3 cards' }));
    expect(screen.getByText('3 banked')).toBeTruthy();
  });
});

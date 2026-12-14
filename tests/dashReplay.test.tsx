// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DASH_PUZZLES, dailyDashSeed, dashPuzzle, dashTier } from '../src/games/settable/dashPuzzles';
import { verdict } from '../src/games/settable/DashScreen';
import { TableScreen } from '../src/games/settable/TableScreen';
import { dailyDashScore, dailyStreak, saveDailyDash } from '../src/games/settable/share';

const need = (seed: number) => DASH_PUZZLES.find((p) => p.seed === seed)!.seats.join('').length;

describe('Dine-In Dash replay loop', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('gets harder as the race goes on, and stays the same for every racer', () => {
    for (const seed of [1, 99, 123456]) {
      const sizes = Array.from({ length: 9 }, (_, i) => need(dashPuzzle(seed, i).seed));
      const easy = Math.max(...sizes.slice(0, 3));
      const medium = sizes.slice(3, 6);
      const hard = sizes.slice(6);
      expect(Math.min(...medium)).toBeGreaterThanOrEqual(easy);
      expect(Math.min(...hard)).toBeGreaterThanOrEqual(Math.max(...medium));
      // No table repeats inside an early tier.
      expect(new Set(sizes.slice(0, 3).map((_, i) => dashPuzzle(seed, i).seed)).size).toBe(3);
      expect(dashPuzzle(seed, 7)).toEqual(dashPuzzle(seed, 7));
    }
    expect([0, 2, 3, 5, 6, 40].map(dashTier)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('gives everyone the same Daily Dash for a date and a new one the next day', () => {
    expect(dailyDashSeed('2026-12-14')).toBe(dailyDashSeed('2026-12-14'));
    expect(dailyDashSeed('2026-12-14')).not.toBe(dailyDashSeed('2026-12-15'));
  });

  it('keeps only the first Daily Dash score and counts a streak of days', () => {
    expect(saveDailyDash('2026-12-12', 4)).toBe(4);
    expect(saveDailyDash('2026-12-13', 6)).toBe(6);
    expect(saveDailyDash('2026-12-13', 9)).toBe(6);
    expect(dailyDashScore('2026-12-13')).toBe(6);
    expect(dailyStreak('2026-12-14')).toBe(2);
    saveDailyDash('2026-12-14', 3);
    expect(dailyStreak('2026-12-14')).toBe(3);
    expect(dailyStreak('2026-12-16')).toBe(0);
  });

  it('frames the finish as a near miss or a new best', () => {
    expect(verdict(3, null)).toBe('First race done. Now beat it.');
    expect(verdict(8, 7)).toBe('New personal best! Up from 7.');
    expect(verdict(7, 7)).toBe('You tied your best. One more table beats it.');
    expect(verdict(6, 7)).toBe('One table short of your best.');
    expect(verdict(4, 7)).toBe('3 tables short of your best of 7.');
  });

  it('opens on Dine-In Dash with the Daily Dash and no Puzzle book', () => {
    render(<TableScreen onExit={() => {}} />);
    expect(screen.queryByText('Puzzle book')).toBeNull();
    expect(screen.getByRole('button', { name: 'Play the Daily Dash' })).toBeTruthy();
    expect(screen.getByText(/New here\?/)).toBeTruthy();
  });

  it('scores a Daily Dash once, then offers share and practice', () => {
    vi.useFakeTimers();
    render(<TableScreen onExit={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play the Daily Dash' }));
    act(() => { vi.advanceTimersByTime(64_000); });
    expect(screen.getByRole('button', { name: 'Race again' })).toBeTruthy();
    expect(screen.getByText('First race done. Now beat it.')).toBeTruthy();
    const today = new Date().toISOString().slice(0, 10);
    expect(dailyDashScore(today)).toBe(0);
    cleanup();
    render(<TableScreen onExit={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Play the Daily Dash' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Share score' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Practise it' })).toBeTruthy();
  });
});

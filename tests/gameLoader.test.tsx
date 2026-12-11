// @vitest-environment jsdom
/** Per-game loading: a calm loading line, then the game; a failed download offers Back and Try again. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lazy, type JSX } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GameLoader } from '../src/ui/screens';

afterEach(cleanup);

describe('GameLoader', () => {
  it('shows a loading status, then the game', async () => {
    let done!: (m: { default: () => JSX.Element }) => void;
    const Game = lazy(() => new Promise<{ default: () => JSX.Element }>((r) => (done = r)));
    render(<GameLoader onExit={() => {}}><Game /></GameLoader>);
    expect(screen.getByRole('status').textContent).toMatch(/Loading the game/);
    done({ default: () => <h1>Board</h1> });
    expect(await screen.findByRole('heading', { name: 'Board' })).toBeTruthy();
  });

  it('a failed download offers Back and Try again', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Game = lazy(() => Promise.reject(new Error('offline')));
    const onExit = vi.fn();
    render(<GameLoader onExit={onExit}><Game /></GameLoader>);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'That game didn’t load' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onExit).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    quiet.mockRestore();
  });
});

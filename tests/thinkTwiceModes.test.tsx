// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { GAMES, gameById, modeHost, type GameInfo } from '../src/games/catalog';
import { Setup } from '../src/ui/Setup';

function Harness() {
  const [game, setGame] = useState<GameInfo>(gameById('thinktwice')!);
  return <Setup key={game.id} game={game} onBack={() => {}} onStart={() => {}} onMode={setGame} />;
}

describe('Think Twice holds Riddles and Tug of War as modes', () => {
  afterEach(cleanup);

  it('shows one lobby game with three modes', () => {
    expect(GAMES.filter((g) => ['thinktwice', 'riddles', 'tug'].includes(g.id)).map((g) => g.id)).toEqual(['thinktwice']);
    expect(modeHost(gameById('riddles')!).id).toBe('thinktwice');
    expect(modeHost(gameById('tug')!).id).toBe('thinktwice');
  });

  it('switches setup between modes under the Think Twice name', () => {
    render(<Harness />);
    expect(screen.getByRole('heading', { name: 'Think Twice' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Riddles' }));
    expect(screen.getByRole('heading', { name: 'Think Twice' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Riddles' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('The Climb')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tug of War · 2 players' }));
    expect(screen.getByRole('button', { name: 'Tug of War · 2 players' }).getAttribute('aria-pressed')).toBe('true');
  });
});

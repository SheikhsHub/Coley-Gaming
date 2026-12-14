// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CheckersScreen } from '../src/games/checkers/CheckersScreen';
import { defaultProfile } from '../src/ui/players';
import type { SeatController } from '../src/engine/session';

afterEach(cleanup);

const profiles = [defaultProfile(0), defaultProfile(1)];
const seats: SeatController[] = [{ kind: 'human' }, { kind: 'human' }];

describe('Checkers screen polish', () => {
  it('starts on the warm Rose & Gray board with distinct piece patterns and supports all 3 board looks independently of piece colours', () => {
    render(
      <CheckersScreen
        profiles={profiles}
        seats={seats}
        timerOn={true}
        turnSeconds={15}
        variant="classic"
        onExit={() => {}}
      />,
    );

    const board = document.querySelector('.ck-board')!;
    expect(board.getAttribute('data-board-look')).toBe('rose');
    expect(document.querySelectorAll('[data-piece-pattern="diamond-ring"]')).toHaveLength(12);
    expect(document.querySelectorAll('[data-piece-pattern="ridge-dot"]')).toHaveLength(12);

    // Switch to Walnut & Ivory and Black & White
    fireEvent.click(screen.getByRole('radio', { name: 'Walnut & Ivory' }));
    expect(board.getAttribute('data-board-look')).toBe('walnut');

    fireEvent.click(screen.getByRole('radio', { name: 'Black & White' }));
    expect(board.getAttribute('data-board-look')).toBe('contrast');

    // Piece colour choices remain independent of board look: test Pink vs Red and Black on dark squares
    fireEvent.click(screen.getByRole('radio', { name: 'Player 1 Pink' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Player 2 Red' }));
    expect(document.querySelectorAll('[data-piece-colour="pink"]')).toHaveLength(12);
    expect(document.querySelectorAll('[data-piece-colour="red"]')).toHaveLength(12);

    fireEvent.click(screen.getByRole('radio', { name: 'Player 1 Black' }));
    expect(document.querySelectorAll('[data-piece-colour="black"]')).toHaveLength(12);
    expect(board.getAttribute('data-board-look')).toBe('contrast');

    // In-game badges follow both board colours even when taking the other seat's colour swaps them.
    fireEvent.click(screen.getByRole('radio', { name: 'Player 2 Black' }));
    const badges = document.querySelectorAll<HTMLElement>('.player-bar .player-chip');
    expect(badges[0]!.style.getPropertyValue('--seat')).toBe('#c92a37');
    expect(badges[1]!.style.getPropertyValue('--seat')).toBe('#1e1d23');
  });

  it('selects a movable piece, shows legal destinations, and executes a legal move', () => {
    render(
      <CheckersScreen
        profiles={profiles}
        seats={seats}
        timerOn={false}
        turnSeconds={15}
        variant="classic"
        onExit={() => {}}
      />,
    );

    const movableSq = document.querySelector<HTMLButtonElement>('.ck-sq:has(.ck-piece.movable)')!;
    fireEvent.click(movableSq);
    const targets = document.querySelectorAll<HTMLButtonElement>('.ck-sq.target');
    expect(targets.length).toBeGreaterThan(0);

    fireEvent.click(targets[0]!);
    expect(screen.getByText(/Player 2, tap a piece/)).toBeTruthy();
  });

  it('plays an unmarked Kitchen Table move and huffs the piece that passed on a capture', () => {
    render(<CheckersScreen profiles={profiles} seats={seats} timerOn={false} turnSeconds={15} variant="kitchen" onExit={() => {}} />);
    const click = (r: number, c: number) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Row ${8-r}, column ${c+1}(,|$)`) }));
    click(5, 0);
    expect(document.querySelector('.ck-sq.selected')).not.toBeNull();
    expect(document.querySelector('.ck-sq.target')).toBeNull();
    click(4, 1);
    click(2, 3);
    click(3, 2);
    click(5, 4);
    click(4, 5);
    expect(screen.queryByText('Jump required')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Huff a piece' }));
    click(4, 1);
    expect(screen.getByRole('alert').textContent).toContain('Player 2 huffed a piece');
    expect(screen.queryByRole('button', { name: 'Huff a piece' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Row 4, column 2' })).toBeTruthy();
    expect(screen.getByText('Player 2, tap a piece, then where it goes')).toBeTruthy();
  });

});

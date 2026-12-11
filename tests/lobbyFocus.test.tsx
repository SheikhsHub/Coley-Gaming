// @vitest-environment jsdom
/** Folder stacks are modal: focus stays inside, and goes back to the exact folder button on close. */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Lobby } from '../src/ui/Lobby';
import { CATEGORIES, GAMES } from '../src/games/catalog';

afterEach(cleanup);

const tab = (shift = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey: shift });

describe('lobby folder stacks', () => {
  for (const c of CATEGORIES) {
    it(`${c.label}: traps Tab both ways, Escape returns focus to the folder`, async () => {
      const picked: string[] = [];
      render(<Lobby onPick={(g) => picked.push(g.id)} />);
      const n = GAMES.filter((g) => g.category === c.id).length;
      const folder = screen.getByRole('button', { name: new RegExp(`^${c.label}: ${n} game`) });
      folder.focus();
      await act(async () => fireEvent.click(folder));

      const dialog = screen.getByRole('dialog', { name: `${c.label} games` });
      const buttons = [...dialog.querySelectorAll('button')];
      expect(buttons).toHaveLength(n + 1);
      expect(document.activeElement).toBe(buttons[0]);

      // Forward through every game to Close, then wrap to the first game.
      for (let i = 1; i < buttons.length; i++) {
        tab();
        expect(document.activeElement).toBe(buttons[i]);
      }
      expect(document.activeElement?.getAttribute('aria-label')).toBe(`Close ${c.label}`);
      tab();
      expect(document.activeElement).toBe(buttons[0]);
      // Backward from the first game wraps to Close.
      tab(true);
      expect(document.activeElement).toBe(buttons[buttons.length - 1]);

      // Escape from a game tile closes and puts focus back on this folder.
      buttons[1]!.focus();
      await act(async () => fireEvent.keyDown(buttons[1]!, { key: 'Escape' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: new RegExp(`^${c.label}: `) })));

      // Close button also returns focus; choosing a game picks it.
      await act(async () => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${c.label}: `) })));
      await act(async () => fireEvent.click(screen.getByRole('button', { name: `Close ${c.label}` })));
      await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toMatch(new RegExp(`^${c.label}: `)));
      await act(async () => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${c.label}: `) })));
      const first = screen.getByRole('dialog').querySelector('button')!;
      await act(async () => fireEvent.click(first));
      expect(picked).toEqual([GAMES.filter((g) => g.category === c.id)[0]!.id]);
    });
  }
});

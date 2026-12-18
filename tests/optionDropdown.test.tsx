// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Setup } from '../src/ui/Setup';
import { gameById } from '../src/games/catalog';
import { DROPDOWN_THRESHOLD, sortOptionsAlphabetically } from '../src/ui/OptionDropdown';

afterEach(cleanup);

describe('Setup option pickers & alphabetical fold-down dropdowns', () => {
  it('offers exactly 3 clean Match options for Sketch It', () => {
    const sketch = gameById('sketch')!;
    const match = sketch.settings?.find((s) => s.id === 'rounds');
    expect(match?.options.map((o) => o.label)).toEqual(['12 rounds', '15 rounds', 'Point Race']);
  });

  it('folds Sketch It categories into a closed dropdown sorted alphabetically A–Z', () => {
    render(<Setup game={gameById('sketch')!} onBack={() => {}} onStart={() => {}} />);

    // Closed by default — no listbox visible until opened
    expect(screen.queryByRole('listbox')).toBeNull();
    const trigger = screen.getByRole('button', { name: /Everyday things/i });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Open fold-down and verify strict alphabetical order
    fireEvent.click(trigger);
    const items = screen.getAllByRole('option').map((el) => el.querySelector('.opt-dropdown-item-label')?.textContent);
    const expected = sortOptionsAlphabetically(gameById('sketch')!.variants!).map((v) => v.label);
    expect(items).toEqual(expected);

    // Selecting an option updates the value and folds closed
    fireEvent.click(screen.getByRole('option', { name: /Holidays/i }));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('button', { name: /Holidays/i }).getAttribute('aria-expanded')).toBe('false');
  });

  it('uses the same alphabetical fold-down across Crosswise, Clock Clash, Imposter, and Murder Mystery', () => {
    const cases: { id: string; label: string; count: number }[] = [
      { id: 'crosswords', label: 'Crossword', count: gameById('crosswords')!.settings!.find((s) => s.id === 'puzzle')!.options.length },
      { id: 'clockclash', label: 'Cards', count: gameById('clockclash')!.settings![0]!.options.length },
      { id: 'imposter', label: 'Categories', count: gameById('imposter')!.variants!.length },
      { id: 'mystery', label: 'Case', count: gameById('mystery')!.variants!.length },
    ];

    for (const c of cases) {
      expect(c.count).toBeGreaterThan(DROPDOWN_THRESHOLD);
      render(<Setup game={gameById(c.id)!} onBack={() => {}} onStart={() => {}} />);
      const trigger = document.querySelector<HTMLButtonElement>('.opt-dropdown-trigger')!;
      expect(trigger).toBeTruthy();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');

      fireEvent.click(trigger);
      const listbox = screen.getByRole('listbox', { name: c.label });
      const labels = Array.from(listbox.querySelectorAll('.opt-dropdown-item-label')).map((el) => el.textContent ?? '');
      expect(labels).toHaveLength(c.count);
      expect(labels).toEqual(
        [...labels].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })),
      );
      cleanup();
    }
  });
});

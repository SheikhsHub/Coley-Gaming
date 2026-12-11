// @vitest-environment jsdom
/**
 * Think Twice on one screen: a whole match, then two rematches in a row. Each
 * rematch must start clean: no answer card left over, scores at zero,
 * puzzle 1, a full clock and an empty answer box.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThinkScreen } from '../src/games/thinktwice/ThinkScreen';
import { defaultProfile } from '../src/ui/players';

afterEach(cleanup);

const profiles = [0, 1].map(defaultProfile);
const seats = [{ kind: 'human' as const }, { kind: 'human' as const }];

/** Both people pass every puzzle: 0–0 after the main puzzles, sudden death until the deck runs out (a draw). */
async function playOutByPassing() {
  for (let n = 0; n < 300 && !screen.queryByRole('button', { name: 'Play again' }); n++) {
    const next = screen.queryByRole('button', { name: 'Next puzzle' });
    if (next) {
      await act(async () => fireEvent.click(next));
      continue;
    }
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pass' })));
  }
}

describe('Think Twice screen', () => {
  it('plays a full match through sudden death, then two clean rematches', async () => {
    render(<ThinkScreen profiles={profiles} seats={seats} timerOn turnSeconds={25} onExit={() => {}} puzzles={8} />);
    for (let match = 0; match < 3; match++) {
      expect(screen.getByText(/Puzzle 1 of 8/)).toBeTruthy();
      expect(screen.queryByText('The answer', { exact: false })).toBeNull();
      expect(screen.getAllByText(/^0/).length).toBeGreaterThanOrEqual(2);
      const timer = screen.getByRole('timer');
      expect(Number(timer.getAttribute('aria-label')!.split(' ')[0])).toBeGreaterThanOrEqual(24);
      const box = screen.queryByLabelText('Your answer') as HTMLInputElement | null;
      if (box) expect(box.value).toBe('');

      await playOutByPassing();
      // Ties run into sudden death; passing every sudden-death puzzle ends in a draw.
      expect(screen.getByRole('status').textContent).toMatch(/Player 1 & Player 2 win/);
      // The last answer card is still visible under the result, as intended.
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Play again' })));
      // Nothing from the finished match may cover the new one.
      expect(screen.queryByRole('button', { name: 'Next puzzle' })).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
    }
  });
});

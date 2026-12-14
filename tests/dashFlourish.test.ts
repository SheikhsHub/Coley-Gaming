import { describe, expect, it } from 'vitest';
import { COUNT_MS, FLY_MS, heldBack } from '../src/games/settable/DashScreen';

describe('Dine-In Dash bonus flourish', () => {
  it('holds the whole bonus back while it flies to the clock', () => {
    for (const seconds of [10, 15, 30]) {
      expect(heldBack(seconds, 0)).toBe(seconds);
      expect(heldBack(seconds, FLY_MS - 1)).toBe(seconds);
    }
  });

  it('counts the seconds onto the clock, never backwards, and ends with all of them shown', () => {
    for (const seconds of [10, 15, 30]) {
      let previous = seconds;
      for (let t = FLY_MS; t <= FLY_MS + COUNT_MS; t += 16) {
        const held = heldBack(seconds, t);
        expect(held).toBeLessThanOrEqual(previous);
        expect(held).toBeGreaterThanOrEqual(0);
        previous = held;
      }
      expect(heldBack(seconds, FLY_MS + COUNT_MS)).toBe(0);
    }
  });

  it('shows the full bonus within about 1.3 seconds of the match', () => {
    expect(FLY_MS + COUNT_MS).toBeLessThanOrEqual(1300);
  });
});

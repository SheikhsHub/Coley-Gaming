import { describe, expect, it } from 'vitest';
import { ALL_GAMES } from '../src/games/catalog';
import { ONLINE_GAMES } from '../src/online/registry';

// Setup offers the catalogue's player counts; the rules refuse anything outside their own.
// If these drift apart, picking the top count crashes the game on start.
describe('player limits', () => {
  it('every online game allows exactly the player counts the setup screen offers', () => {
    for (const [id, g] of Object.entries(ONLINE_GAMES)) {
      const info = ALL_GAMES.find((x) => x.id === id);
      if (!info || info.retired) continue;
      expect(g.rules.maxPlayers, `${id} max`).toBe(info.maxPlayers);
      expect(g.rules.minPlayers, `${id} min`).toBeLessThanOrEqual(info.minPlayers);
    }
  });
});

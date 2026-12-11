import { describe, expect, it } from 'vitest';
import { PLAYER_ICONS, defaultProfile, hasColourClash } from '../src/ui/players';
import { GAMES, LOBBY_GAMES, gameById, turnSeconds } from '../src/games/catalog';

describe('player identity', () => {
  it('ships the starting icon set from the brief', () => {
    expect(PLAYER_ICONS.map((i) => i.id)).toEqual(['crown', 'blow-dryer', 'book', 'basketball', 'x', 'o']);
  });

  it('gives four default seats distinct icons and colours', () => {
    const four = [0, 1, 2, 3].map(defaultProfile);
    expect(new Set(four.map((p) => p.icon)).size).toBe(4);
    expect(hasColourClash(four)).toBe(false);
  });

  it('detects a shared colour', () => {
    expect(hasColourClash([defaultProfile(0), { ...defaultProfile(1), colour: defaultProfile(0).colour }])).toBe(true);
  });
});

describe('game catalogue', () => {
  it('keeps six trivia games off the lobby for now, without deleting them', () => {
    const off = ['factfib', 'timecapsule', 'timeline', 'auction', 'feud', 'bluff'];
    expect(GAMES.filter((g) => g.hidden).map((g) => g.id)).toEqual(off);
    expect(LOBBY_GAMES).toHaveLength(23);
    expect(LOBBY_GAMES.some((g) => off.includes(g.id))).toBe(false);
  });

  it('lists the twenty-nine games with Spades featured, all within 1–4 players except the party games (up to 8)', () => {
    expect(GAMES).toHaveLength(29);
    expect(GAMES.filter((g) => g.featured).map((g) => g.id)).toEqual(['spades']);
    for (const g of GAMES) {
      expect(g.minPlayers).toBeGreaterThanOrEqual(1);
      expect(g.maxPlayers).toBeLessThanOrEqual(['imposter', 'mystery'].includes(g.id) ? 8 : 4);
      expect(g.minPlayers).toBeLessThanOrEqual(g.maxPlayers);
    }
  });
});

describe('turn length', () => {
  it('is 15 seconds by default and 30 for Go', () => {
    expect(turnSeconds(gameById('checkers')!)).toBe(15);
    expect(turnSeconds(gameById('go')!)).toBe(30);
  });
});

import { describe, expect, it } from 'vitest';
import { PLAYER_COLOURS, PLAYER_ICONS, defaultProfile, hasColourClash, isPlayerIcon } from '../src/ui/players';
import { GAMES, gameById, turnSeconds } from '../src/games/catalog';

describe('player identity', () => {
  it('offers the supplied sixteen tokens and sixteen distinct game colours', () => {
    expect(PLAYER_ICONS.map((i) => i.id)).toEqual([
      'lion', 'blow-dryer', 'basketball', 'graduation-cap', 'crown', 'keyboard', 'lightning', 'moon',
      'heart', 'flame', 'diamond', 'controller', 'phone', 'lion-pink', 'lion-yellow', 'lion-red',
    ]);
    expect(new Set(PLAYER_COLOURS.map((colour) => colour.id)).size).toBe(16);
    expect(['book', 'x', 'o'].every(isPlayerIcon)).toBe(true);
    expect(isPlayerIcon('unknown')).toBe(false);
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
  it('lists 24 games with Sketch It featured and Checkers visible', () => {
    expect(GAMES).toHaveLength(24);
    for (const cut of ['ttt', 'war', 'solitaire', 'holdem', 'go', 'morris', 'riddles', 'tug']) expect(GAMES.some((g) => g.id === cut), cut).toBe(false);
    expect(GAMES.filter((g) => g.featured === 'lead').map((g) => g.id)).toEqual(['sketch']);
    expect(GAMES.filter((g) => g.featured === 'second').map((g) => g.id)).toEqual(['checkers']);
    for (const g of GAMES) {
      expect(g.minPlayers).toBeGreaterThanOrEqual(1);
      expect(g.maxPlayers).toBeLessThanOrEqual(['imposter', 'mystery', 'stash', 'bingo'].includes(g.id) ? 8 : ['memoryvault', 'grammar', 'lowbattery'].includes(g.id) ? 6 : 4);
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

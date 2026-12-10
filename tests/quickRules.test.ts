import { describe, expect, it } from 'vitest';
import { GAMES } from '../src/games/catalog';
import { QUICK_RULES } from '../src/games/quickRules';

describe('quick rules', () => {
  it('every game has a rules sheet with tips', () => {
    for (const g of GAMES) {
      const sections = QUICK_RULES[g.id];
      expect(sections?.length, g.id).toBeGreaterThan(0);
      expect(sections!.some((s) => /tip/i.test(s.title)), g.id).toBe(true);
      for (const s of sections!) expect(s.items.length, `${g.id}: ${s.title}`).toBeGreaterThan(0);
    }
  });

  it('Spades seat labels pair partners across the table', () => {
    const labels = GAMES.find((g) => g.id === 'spades')!.seatLabels!;
    expect(labels[0]!.startsWith('Team 1')).toBe(true);
    expect(labels[2]!.startsWith('Team 1')).toBe(true);
    expect(labels[1]!.startsWith('Team 2')).toBe(true);
    expect(labels[3]!.startsWith('Team 2')).toBe(true);
  });
});

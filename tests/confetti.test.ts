import { describe, expect, it } from 'vitest';
import { isWinterSeason } from '../src/ui/Confetti';

describe('Celebration seasonal theme', () => {
  it('activates the winter snow-globe theme during December, January, and February', () => {
    expect(isWinterSeason(new Date('2026-12-17T12:00:00Z'))).toBe(true);
    expect(isWinterSeason(new Date('2027-01-15T12:00:00Z'))).toBe(true);
    expect(isWinterSeason(new Date('2027-02-28T12:00:00Z'))).toBe(true);
  });

  it('stays on classic confetti & balloons outside winter months', () => {
    expect(isWinterSeason(new Date('2026-04-10T12:00:00Z'))).toBe(false);
    expect(isWinterSeason(new Date('2026-07-04T12:00:00Z'))).toBe(false);
    expect(isWinterSeason(new Date('2026-10-31T12:00:00Z'))).toBe(false);
  });
});

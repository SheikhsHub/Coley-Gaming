import { describe, expect, it } from 'vitest';
import { MORE_SPECS, RH_MORE, catsOf } from '../src/games/redherring/puzzlesMore';
import { DAILY_LIST, dailyIndex } from '../src/games/redherring/daily';
import { DAILY_EPOCH, dailyNumber, dailyShareText, dateKey, solvedToday, streakOf } from '../src/games/redherring/dailyCore';
import { RH_PUZZLES } from '../src/games/redherring/puzzles';
import { shareResult } from '../src/ui/share';

/** Count the ways to split the words into 4 groups, each inside one declared category. */
function partitions(words: string[], cats: string[][]): number {
  const sets = cats.map((c) => new Set(c));
  const groups: string[][] = [];
  const rec = (rest: string[]): number => {
    if (!rest.length) return 1;
    const first = rest[0]!;
    let n = 0;
    const others = rest.slice(1);
    const pick = (from: number, chosen: string[]) => {
      if (chosen.length === 3) {
        const group = [first, ...chosen];
        if (sets.some((s) => group.every((w) => s.has(w)))) {
          const left = rest.filter((w) => !group.includes(w));
          n += rec(left);
        }
        return;
      }
      for (let i = from; i < others.length; i++) pick(i + 1, [...chosen, others[i]!]);
    };
    pick(0, []);
    return n;
  };
  void groups;
  return rec(words);
}

describe('60 extra Red Herring puzzles', () => {
  it('has 20 per level, ids RH-031 to RH-090', () => {
    expect(RH_MORE).toHaveLength(60);
    expect(RH_MORE.map((p) => p.id)).toEqual(Array.from({ length: 60 }, (_, i) => `RH-${String(31 + i).padStart(3, '0')}`));
    for (const lv of [1, 2, 3]) expect(RH_MORE.filter((p) => p.level === lv)).toHaveLength(20);
  });

  it.each(MORE_SPECS.map((m, i) => [RH_MORE[i]!.id, m] as const))('%s has exactly one valid solution', (_id, m) => {
    const p = RH_MORE.find((x) => x.id === _id)!;
    const words = p.links.flatMap((l) => l.words);
    expect(new Set(words).size).toBe(16);
    expect(words.every((w) => /^[A-Z]+$/.test(w))).toBe(true);
    expect(p.links).toHaveLength(4);
    expect(p.baits.length).toBeGreaterThanOrEqual(1);
    expect(partitions(words, catsOf(m))).toBe(1);
  });
});

describe('Daily', () => {
  it('lists every puzzle once and wraps after 90 days', () => {
    expect(DAILY_LIST).toHaveLength(90);
    expect(new Set(DAILY_LIST).size).toBe(90);
    expect(dailyIndex(1)).toBe(dailyIndex(91));
    expect(RH_PUZZLES[dailyIndex(1)]!.id).toBe(DAILY_LIST[0]);
  });
  it('gives one puzzle per local date, changing at midnight', () => {
    const a = new Date(2026, 11, 20, 0, 0, 1);
    const b = new Date(2026, 11, 20, 23, 59, 59);
    const c = new Date(2026, 11, 21, 0, 0, 1);
    expect(dailyNumber(a)).toBe(dailyNumber(b));
    expect(dailyNumber(c)).toBe(dailyNumber(a) + 1);
    expect(dateKey(new Date(2026, 11, 16))).toBe(DAILY_EPOCH);
    expect(dailyNumber(new Date(2026, 11, 16))).toBe(1);
  });
  it('counts streaks and solved today', () => {
    const rec = { '2026-12-18': 2, '2026-12-19': 1, '2026-12-20': 4 };
    expect(streakOf(rec, '2026-12-20')).toBe(3);
    expect(streakOf(rec, '2026-12-21')).toBe(3);
    expect(streakOf(rec, '2026-12-23')).toBe(0);
    expect(solvedToday(rec, '2026-12-20')).toBe(true);
    expect(solvedToday(rec, '2026-12-21')).toBe(false);
  });
  it('share text gives no answers', () => {
    const t = dailyShareText(5, true, 3, 4, 2);
    expect(t).toContain('Daily #5');
    for (const p of RH_PUZZLES) for (const l of p.links) for (const w of l.words) expect(t).not.toContain(w);
  });
});

describe('share', () => {
  it('falls back to copying the text with the site link', async () => {
    let copied = '';
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (s: string) => void (copied = s) } }, configurable: true });
    expect(await shareResult('Score 10')).toBe('copied');
    expect(copied).toContain('Score 10');
    expect(copied).toContain('https://coley-gaming.vercel.app');
  });
});

describe('no hints on the board', () => {
  it('the new puzzles carry no tile labels or icons', () => {
    for (const p of RH_MORE) for (const t of p.tiles ?? []) expect(t.s ?? t.g).toBeUndefined();
  });
});

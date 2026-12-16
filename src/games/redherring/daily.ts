/** The Daily list itself: which puzzle is Daily number n. */
import { RH_PUZZLES } from './puzzles';
export * from './dailyCore';

/** The numbered list: Apprentice, Tactician, Grandmaster, repeating, each level in puzzle order. 90 days, then it starts again. */
export const DAILY_LIST: string[] = (() => {
  const by = (lv: number) => RH_PUZZLES.filter((p) => p.level === lv).map((p) => p.id);
  const [a, b, c] = [by(1), by(2), by(3)];
  return a.flatMap((id, i) => [id, b[i]!, c[i]!]);
})();

/** The puzzle (an index into RH_PUZZLES) for Daily number `n`. */
export const dailyIndex = (n: number): number => {
  const id = DAILY_LIST[(((n - 1) % DAILY_LIST.length) + DAILY_LIST.length) % DAILY_LIST.length]!;
  return RH_PUZZLES.findIndex((p) => p.id === id);
};


import { shareOrigin, sharePath } from '../../online/origin';

const KEY = 'allhere.settable.best.v1';

function scores(): Record<string, number> {
  try {
    const val: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (val && typeof val === 'object' && !Array.isArray(val)) return val as Record<string, number>;
  } catch {
    // Private browsing can prevent storage.
  }
  return {};
}

export function bestFor(date: string): number | null {
  const best = scores()[date];
  return typeof best === 'number' && Number.isInteger(best) && best >= 0 ? best : null;
}

export function saveBest(date: string, movesLeft: number): number {
  const best = Math.max(bestFor(date) ?? 0, movesLeft);
  try {
    const updated = { ...scores(), [date]: best };
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(updated).sort(([a], [b]) => a.localeCompare(b)).slice(-90))));
  } catch {
    // A score is still shown for the current visit.
  }
  return best;
}

export function puzzleLink(date: string): string {
  const url = new URL(sharePath(), shareOrigin());
  url.searchParams.set('table', date);
  return url.href;
}

const DAILY_KEY = 'allhere.settable.daily-dash.v1';

function dailyScores(): Record<string, number> {
  try {
    const val: unknown = JSON.parse(localStorage.getItem(DAILY_KEY) ?? '{}');
    if (val && typeof val === 'object' && !Array.isArray(val)) return val as Record<string, number>;
  } catch {
    // Private browsing can prevent storage.
  }
  return {};
}

/** The scored Daily Dash result for a date: only the first finished race counts. */
export function dailyDashScore(date: string): number | null {
  const score = dailyScores()[date];
  return typeof score === 'number' && Number.isInteger(score) && score >= 0 ? score : null;
}

export function saveDailyDash(date: string, tables: number): number {
  const kept = dailyDashScore(date);
  if (kept !== null) return kept;
  try {
    const updated = { ...dailyScores(), [date]: tables };
    localStorage.setItem(DAILY_KEY, JSON.stringify(Object.fromEntries(Object.entries(updated).sort(([a], [b]) => a.localeCompare(b)).slice(-90))));
  } catch {
    // The score is still shown for this visit.
  }
  return tables;
}

/** Consecutive days with a scored Daily Dash, ending today or yesterday. */
export function dailyStreak(today: string): number {
  const scores = dailyScores();
  const day = (offset: number) => new Date(Date.parse(today + 'T00:00:00Z') - offset * 86_400_000).toISOString().slice(0, 10);
  let offset = scores[today] === undefined ? 1 : 0;
  let streak = 0;
  while (scores[day(offset)] !== undefined) { streak++; offset++; }
  return streak;
}

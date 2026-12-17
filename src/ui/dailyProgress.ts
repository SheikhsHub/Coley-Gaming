/**
 * "Today's Table" daily habit tracker across the 3 Daily Anchor games:
 * Red Herring, Crosswise, and Set the Table.
 *
 * Tracks today's completions (0–3), consecutive daily streak, and 1 free weekly
 * Streak Freeze that automatically protects a single missed day.
 */
import { dateKey, loadDaily, solvedToday } from '../games/redherring/dailyCore';
import { track } from './analytics';

export type DailyAnchorId = 'redherring' | 'crosswords' | 'settable';

export const DAILY_ANCHORS: readonly { id: DailyAnchorId; label: string; short: string }[] = [
  { id: 'redherring', label: 'Double Take', short: 'Double Take' },
  { id: 'crosswords', label: 'Crosswise', short: 'Crosswise' },
  { id: 'settable', label: 'Set the Table', short: 'Set the Table' },
];

export interface DailyProgressStore {
  /** Map of YYYY-MM-DD -> completed anchor game ids. */
  days: Record<string, DailyAnchorId[]>;
  /** YYYY-MM-DD dates where a Streak Freeze was consumed. */
  freezesUsed: string[];
}

export interface DailySummary {
  today: string;
  completed: DailyAnchorId[];
  total: number;
  streak: number;
  freezeAvailable: boolean;
  freezeUsedRecently: boolean;
}

const STORAGE_KEY = 'allhere.dailyTable.v1';

function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function loadDailyProgress(): DailyProgressStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { days: {}, freezesUsed: [] };
    const parsed = JSON.parse(raw) as Partial<DailyProgressStore>;
    return {
      days: parsed.days && typeof parsed.days === 'object' ? parsed.days : {},
      freezesUsed: Array.isArray(parsed.freezesUsed) ? parsed.freezesUsed : [],
    };
  } catch {
    return { days: {}, freezesUsed: [] };
  }
}

export function saveDailyProgress(store: DailyProgressStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* storage unavailable */
  }
}

export function recordDailyCompletion(gameId: DailyAnchorId, today = dateKey()): DailyProgressStore {
  const store = loadDailyProgress();
  const list = new Set<DailyAnchorId>(store.days[today] ?? []);
  list.add(gameId);
  const next: DailyProgressStore = {
    ...store,
    days: { ...store.days, [today]: [...list] },
  };
  saveDailyProgress(next);
  track('daily_complete', { game: gameId });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('allhere:daily-updated', { detail: { gameId, today } }));
  }
  return next;
}

/**
 * Computes today's progress, current streak, and whether the free weekly
 * Streak Freeze is available (1 freeze per rolling 7-day window).
 */
export function summarizeDailyProgress(today = dateKey(), store = loadDailyProgress()): DailySummary {
  const days = { ...store.days };
  // Mirror existing Red Herring daily completion so legacy solves count automatically.
  const rh = loadDaily();
  if (solvedToday(rh, today)) {
    const set = new Set<DailyAnchorId>(days[today] ?? []);
    set.add('redherring');
    days[today] = [...set];
  }

  const completed = days[today] ?? [];
  const usedSet = new Set(store.freezesUsed);

  // Check if a freeze was used in the last 7 days (rolling weekly allowance).
  let freezeUsedInWindow = false;
  for (let i = 0; i < 7; i++) {
    if (usedSet.has(shiftDay(today, -i))) {
      freezeUsedInWindow = true;
      break;
    }
  }

  // Count consecutive days with >=1 completion, allowing 1 auto-freeze gap if available.
  let streak = 0;
  let freezeAvailable = !freezeUsedInWindow;
  let freezeUsedRecently = freezeUsedInWindow;
  let cursor = completed.length > 0 ? today : shiftDay(today, -1);

  for (let i = 0; i < 365; i++) {
    const done = (days[cursor]?.length ?? 0) > 0;
    if (done) {
      streak++;
      cursor = shiftDay(cursor, -1);
      continue;
    }
    if (usedSet.has(cursor)) {
      // Previously frozen day preserves the chain without incrementing streak count.
      cursor = shiftDay(cursor, -1);
      continue;
    }
    // If today is not yet done and yesterday was missed, check if the day before had activity
    // and we have a weekly freeze available to protect the streak.
    const priorDay = shiftDay(cursor, -1);
    if (freezeAvailable && (days[priorDay]?.length ?? 0) > 0) {
      freezeAvailable = false;
      freezeUsedRecently = true;
      cursor = priorDay;
      continue;
    }
    break;
  }

  return {
    today,
    completed,
    total: DAILY_ANCHORS.length,
    streak,
    freezeAvailable,
    freezeUsedRecently,
  };
}

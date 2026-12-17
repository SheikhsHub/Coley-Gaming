/**
 * Red Herring Daily: one puzzle a day, the same for everyone, taken by date from one
 * fixed numbered list. The day changes at local midnight; no server is involved.
 * This file holds no puzzle data, so the home screen can use it without loading the puzzles.
 */

/** Daily #1 is this local date. */
export const DAILY_EPOCH = '2026-12-16';

const pad = (n: number) => String(n).padStart(2, '0');

/** The local calendar date as YYYY-MM-DD. */
export const dateKey = (d: Date = new Date()): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const dayCount = (key: string): number => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};

/** Which Daily it is (1 on the first day). Dates before the first day count as #1. */
export const dailyNumber = (d: Date = new Date()): number => Math.max(1, dayCount(dateKey(d)) - dayCount(DAILY_EPOCH) + 1);

/** Solved days: local date to Assumptions left. */
export type DailyRecord = Record<string, number>;
const KEY = 'allhere.rh.daily';

export function loadDaily(): DailyRecord {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as DailyRecord) : {};
  } catch {
    return {};
  }
}

export function recordDaily(key: string, left: number): DailyRecord {
  const next = { ...loadDaily(), [key]: left };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: the streak just won't persist */
  }
  return next;
}

/** Days in a row solved, counting back from today (or from yesterday, if today is still open). */
export function streakOf(rec: DailyRecord, today: string): number {
  let day = dayCount(today);
  if (rec[keyOf(day)] === undefined) day -= 1;
  let n = 0;
  while (rec[keyOf(day)] !== undefined) {
    n++;
    day--;
  }
  return n;
}

function keyOf(day: number): string {
  const d = new Date(day * 86_400_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export const solvedToday = (rec: DailyRecord, today: string = dateKey()): boolean => rec[today] !== undefined;

/** What Share sends for a Daily: no words, no Links, nothing that gives an answer away. */
export function dailyShareText(n: number, solved: boolean, left: number, max: number, streak: number): string {
  const pips = '🩷'.repeat(left) + '⚫'.repeat(Math.max(0, max - left));
  return `Double Take Daily #${n}\n${solved ? `Solved ${pips}` : `Missed ${pips}`}${streak > 1 ? `\n${streak}-day streak` : ''}`;
}

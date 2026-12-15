/**
 * Daily Hidden Link: one puzzle a day, the same for everyone, played solo.
 * Pick three tiles that belong together. Four mistakes ends the day.
 * Pure: no React, no DOM, no network. Storage helpers are separate and guarded.
 */
import { seededRng, shuffle } from '../../engine/rng';
import { PUZZLES, type LinkPuzzle } from './puzzles';

export const DAILY_MISTAKES = 4;
const EPOCH = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;

/** A fixed shuffle of the bank, so the daily order never shows the bank's order. */
const ORDER = shuffle(PUZZLES.map((_, i) => i), seededRng(0x5eed1ced));

export function dayNumber(date: string): number {
  return Math.floor((Date.parse(date + 'T00:00:00Z') - EPOCH) / DAY);
}

export function dailyIndex(date: string): number {
  const n = ORDER.length;
  return ORDER[((dayNumber(date) % n) + n) % n]!;
}

export function dailyPuzzle(date: string): LinkPuzzle {
  return PUZZLES[dailyIndex(date)]!;
}

/** Tile ids 0–11 in screen order for the day; tile t is item t % 3 of group t / 3. */
export function dailyOrder(date: string): number[] {
  return shuffle(Array.from({ length: 12 }, (_, i) => i), seededRng(dayNumber(date) * 7919 + 17));
}

export interface DailyState {
  solved: number[];
  /** Every submitted guess, as the group of each picked tile, for the share grid. */
  guesses: number[][];
  /** Tile sets already tried, so the same wrong guess never costs twice. */
  tried: string[];
  mistakes: number;
  done: boolean;
  won: boolean;
}

export const startDaily = (): DailyState => ({ solved: [], guesses: [], tried: [], mistakes: 0, done: false, won: false });

export type GuessResult = 'right' | 'one-away' | 'wrong' | 'repeat';

export function guessDaily(s: DailyState, tiles: number[]): { state: DailyState; result: GuessResult } {
  if (s.done || tiles.length !== 3 || new Set(tiles).size !== 3) return { state: s, result: 'wrong' };
  const key = [...tiles].sort((x, y) => x - y).join();
  if (s.tried.includes(key)) return { state: s, result: 'repeat' };
  const groups = tiles.map((t) => Math.floor(t / 3));
  const base = { ...s, guesses: [...s.guesses, groups], tried: [...s.tried, key] };
  if (groups.every((g) => g === groups[0])) {
    const solved = [...s.solved, groups[0]!];
    const won = solved.length === 4;
    return { state: { ...base, solved, done: won, won }, result: 'right' };
  }
  const mistakes = s.mistakes + 1;
  const oneAway = groups.some((g) => groups.filter((x) => x === g).length === 2);
  return { state: { ...base, mistakes, done: mistakes >= DAILY_MISTAKES }, result: oneAway ? 'one-away' : 'wrong' };
}

/** All Here colours, easiest to hardest: yellow, pink, grey, black. */
const SQUARES = ['💛', '🩷', '🩶', '🖤'];

export function shareText(date: string, s: DailyState, url: string): string {
  const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'));
  const head = s.won ? `Hidden Link · ${day} · ${s.mistakes === 0 ? 'perfect' : `${s.mistakes} ${s.mistakes === 1 ? 'mistake' : 'mistakes'}`}` : `Hidden Link · ${day} · ${s.solved.length} of 4`;
  return [head, ...s.guesses.map((g) => g.map((x) => SQUARES[x]).join('')), url].join('\n');
}

// Storage: the first finished game each day is the one that counts.
const KEY = 'allhere.hiddenlink.daily.v1';
export interface DailyRecord { won: boolean; mistakes: number; guesses: number[][]; solved: number[] }

function records(): Record<string, DailyRecord> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, DailyRecord>) : {};
  } catch {
    return {};
  }
}

export function dailyRecord(date: string): DailyRecord | null {
  const r = records()[date];
  return r && Array.isArray(r.guesses) && Array.isArray(r.solved) ? r : null;
}

export function saveDailyRecord(date: string, s: DailyState): void {
  if (dailyRecord(date)) return;
  try {
    const all = { ...records(), [date]: { won: s.won, mistakes: s.mistakes, guesses: s.guesses, solved: s.solved } };
    const kept = Object.entries(all).sort(([a], [b]) => a.localeCompare(b)).slice(-120);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Private browsing: the result still shows for this visit.
  }
}

/** Days in a row solved, ending today or yesterday. */
export function dailyLinkStreak(today: string): number {
  const all = records();
  const day = (offset: number) => new Date(Date.parse(today + 'T00:00:00Z') - offset * DAY).toISOString().slice(0, 10);
  let offset = all[today]?.won ? 0 : 1;
  let streak = 0;
  while (all[day(offset)]?.won) { streak++; offset++; }
  return streak;
}

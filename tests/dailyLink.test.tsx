// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PUZZLES } from '../src/games/hiddenlink/puzzles';
import { DAILY_MISTAKES, dailyIndex, dailyLinkStreak, dailyOrder, dailyPuzzle, guessDaily, saveDailyRecord, shareText, startDaily } from '../src/games/hiddenlink/daily';
import { DailyLink } from '../src/games/hiddenlink/DailyLink';

const g = (k: number) => [k * 3, k * 3 + 1, k * 3 + 2];

describe('Daily Hidden Link', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('has 150+ unique puzzles and never repeats a puzzle within a full cycle of days', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(150);
    const keys = new Set(PUZZLES.map((p) => p.groups.map((x) => x.link).join('|')));
    expect(keys.size).toBe(PUZZLES.length);
    const seen = new Set<number>();
    for (let d = 0; d < PUZZLES.length; d++) seen.add(dailyIndex(new Date(Date.UTC(2026, 0, 1) + d * 86_400_000).toISOString().slice(0, 10)));
    expect(seen.size).toBe(PUZZLES.length);
    expect(dailyPuzzle('2026-12-14')).toBe(dailyPuzzle('2026-12-14'));
    expect(dailyOrder('2026-12-14')).toEqual(dailyOrder('2026-12-14'));
  });

  it('solves groups, flags one-away, ignores repeats and ends after four mistakes', () => {
    let s = startDaily();
    s = guessDaily(s, g(2)).state;
    expect(s.solved).toEqual([2]);
    let r = guessDaily(s, [0, 1, 3]);
    expect(r.result).toBe('one-away');
    s = r.state;
    expect(guessDaily(s, [3, 1, 0]).result).toBe('repeat');
    for (const t of [[0, 3, 9], [1, 4, 10], [2, 5, 11]]) s = guessDaily(s, t).state;
    expect(s.mistakes).toBe(DAILY_MISTAKES);
    expect(s.done && !s.won).toBe(true);
    expect(shareText('2026-12-14', s, 'https://x').split('\n')[0]).toBe('Hidden Link · Dec 14 · 1 of 4');
  });

  it('wins with every group, shares a perfect grid and counts a streak', () => {
    let s = startDaily();
    for (const k of [0, 1, 2, 3]) s = guessDaily(s, g(k)).state;
    expect(s.won).toBe(true);
    expect(shareText('2026-12-14', s, 'u')).toBe('Hidden Link · Dec 14 · perfect\n🟨🟨🟨\n🟩🟩🟩\n🟦🟦🟦\n🟪🟪🟪\nu');
    saveDailyRecord('2026-12-13', s);
    saveDailyRecord('2026-12-14', s);
    expect(dailyLinkStreak('2026-12-14')).toBe(2);
  });

  it('plays on screen: pick three, submit, see the group', () => {
    render(<DailyLink date="2026-12-14" onExit={() => {}} />);
    const p = dailyPuzzle('2026-12-14');
    for (const item of p.groups[0]!.items) fireEvent.click(screen.getByRole('button', { name: item }));
    fireEvent.click(screen.getByRole('button', { name: /Submit/ }));
    expect(screen.getByText(p.groups[0]!.link)).toBeTruthy();
    expect(screen.getByText('That’s a group.')).toBeTruthy();
  });
});

import { rosterProfile, saveRoster } from '../src/ui/players';

describe('Family names', () => {
  beforeEach(() => localStorage.clear());
  it('remembers named people by seat and skips default names and computers', () => {
    expect(rosterProfile(0).name).toBe('Player 1');
    saveRoster([{ ...rosterProfile(0), name: 'Terry' }, { ...rosterProfile(1), name: 'Player 2' }, { ...rosterProfile(2), name: 'Robot' }], [true, true, false]);
    expect(rosterProfile(0).name).toBe('Terry');
    expect(rosterProfile(1).name).toBe('Player 2');
    expect(rosterProfile(2).name).toBe('Player 3');
  });
});

import { casePages } from '../src/games/mystery/MysteryScreen';

describe('Murder Mystery read-aloud', () => {
  it('splits the story two sentences per page, then the facts', () => {
    const pages = casePages('One. Two! Three? Four. Five.', [['The victim', 'Gerald.']]);
    expect(pages.map((p) => p.text)).toEqual(['One. Two!', 'Three? Four.', 'Five.', 'Gerald.']);
    expect(pages[3]!.head).toBe('The victim');
    expect(casePages('The new investor, Mr. Crane, was found. Doors were bolted.', []).map((p) => p.text)).toEqual(['The new investor, Mr. Crane, was found. Doors were bolted.']);
  });
});

// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { PACKS } from '../src/games/clockclash/packs';
import { recordDailyCompletion, summarizeDailyProgress } from '../src/ui/dailyProgress';
import { createGroup, joinOrUpdateGroup, leaveGroup, loadGroups } from '../src/ui/groups';

beforeEach(() => {
  localStorage.clear();
});

describe('Sprint 2: Vault harvest, Today’s Table streak freeze, and Persistent Groups', () => {
  it('harvests the vaulted Riddles and Think Twice banks into Clock Clash', () => {
    expect(PACKS.riddles).toBeDefined();
    expect(PACKS.riddles.label).toBe('Riddles');
    expect(PACKS.riddles.cards.length).toBeGreaterThan(100);
    expect(PACKS.riddles.cards[0]!.q.length).toBeGreaterThan(10);
    expect(PACKS.riddles.cards[0]!.a.length).toBeGreaterThan(0);

    expect(PACKS.teasers).toBeDefined();
    expect(PACKS.teasers.label).toBe('Brain Teasers');
    expect(PACKS.teasers.cards.length).toBeGreaterThan(20);
  });

  it('tracks Today’s Table completions, streak, and automatic weekly Streak Freeze', () => {
    // Played 2 days ago and today (missed yesterday -> protected by weekly freeze).
    recordDailyCompletion('redherring', '2026-12-14');
    recordDailyCompletion('crosswords', '2026-12-16');
    const summary = summarizeDailyProgress('2026-12-16');
    expect(summary.completed).toEqual(['crosswords']);
    expect(summary.total).toBe(3);
    expect(summary.streak).toBe(2);
    expect(summary.freezeAvailable).toBe(false);
    expect(summary.freezeUsedRecently).toBe(true);
  });

  it('creates, joins, updates, and leaves persistent Friend Groups (Tables)', () => {
    const created = createGroup('Coley Family', 'Omar', ['redherring'], 3, '2026-12-16');
    expect(created.code).toHaveLength(6);
    expect(loadGroups()).toHaveLength(1);

    const joined = joinOrUpdateGroup(created.code, created.name, 'Maya', ['redherring', 'crosswords'], 5, '2026-12-16');
    expect(joined?.members).toHaveLength(2);

    const afterLeave = leaveGroup(created.code);
    expect(afterLeave).toHaveLength(0);
  });
});

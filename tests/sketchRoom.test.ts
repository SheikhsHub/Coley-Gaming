import { describe, expect, it } from 'vitest';
import { fromStroke, toStroke, MAX_POINTS, redactSketch, sketchRoomRules } from '../src/games/sketch/room';
import { seededRng } from '../src/engine/rng';

describe('Sketch It room helpers', () => {
  it('splits long strokes into pieces that join up and fit in a move', () => {
    const points = Array.from({ length: 400 }, (_, i) => ({ x: i / 400, y: 0.5 }));
    const parts = fromStroke({ colour: '#111827', width: 0.018, points }, 3);
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) {
      expect(p.p.length).toBeLessThanOrEqual(MAX_POINTS * 2);
      expect(JSON.stringify({ type: 'stroke', s: p }).length).toBeLessThan(2000);
    }
    // Each piece starts where the last one ended.
    for (let i = 1; i < parts.length; i++) expect(parts[i]!.p.slice(0, 2)).toEqual(parts[i - 1]!.p.slice(-2));
    const total = parts.reduce((n, p) => n + p.p.length / 2, 0) - (parts.length - 1);
    expect(total).toBe(400);
    expect(toStroke(parts[0]!).points[0]).toEqual({ x: 0, y: 0.5 });
    expect(fromStroke({ colour: '#111827', width: 0.018, points: [{ x: 0.5, y: 0.5 }] }, 0)).toHaveLength(1);
  });

  it('hides the word and the upcoming words from guessers', () => {
    const s = sketchRoomRules.setup(3, { pack: 'mix' }, seededRng(1));
    const guesser = (s.drawer + 1) % 3;
    const v = redactSketch(s, guesser);
    expect(v.word).toBe('');
    expect(v.deck).toEqual([]);
    expect(v.shape).toMatch(/_/);
    expect(redactSketch(s, s.drawer).word).toBe(s.word);
  });

  it('tells every phone whether a round end is mid-match (Next round) or the last (Finish game)', () => {
    const s = sketchRoomRules.setup(3, { pack: 'mix', rounds: 10 }, seededRng(2));
    const mid = { ...s, phase: 'roundEnd' as const, round: 3 };
    // Views carry no deck, so the phone cannot work this out itself: the server says so.
    expect(redactSketch(mid, 1).deck).toEqual([]);
    expect(redactSketch(mid, 1).last).toBe(false);
    expect(redactSketch(mid, s.drawer).last).toBe(false);
    const end = { ...s, phase: 'roundEnd' as const, round: s.totalRounds };
    expect(redactSketch(end, 1).last).toBe(true);
    const race = { ...s, phase: 'roundEnd' as const, targetScore: 150, scores: [150, 20, 0] };
    expect(redactSketch(race, 2).last).toBe(true);
    expect(redactSketch({ ...s, phase: 'drawing' as const }, 1).last).toBeUndefined();
  });
});

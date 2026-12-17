import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { applyMove, createState, duelDurationMs, entriesOf, onTimeout, puzzleOf, redactCross, seatSolvedCount, shownLetters } from '../src/games/crosswords/rules';

describe('Crosswise Head-to-Head mode (15 & 20 min)', () => {
  it('gives every player the same puzzle on independent private boards with 15- or 20-minute clocks', () => {
    expect(duelDurationMs('duel15')).toBe(15 * 60 * 1000);
    expect(duelDurationMs('duel20')).toBe(20 * 60 * 1000);
    expect(duelDurationMs('shared')).toBeUndefined();

    let s = createState(2, { puzzle: 'cookout', mode: 'duel15' }, seededRng(1));
    const entries = entriesOf(puzzleOf(s));

    // Seat 0 solves word 0; seat 1 can STILL solve word 0 on their own independent board!
    s = applyMove(s, 0, { kind: 'word', e: 0, text: entries[0]!.answer }).state;
    expect(seatSolvedCount(s, 0)).toBe(1);
    expect(seatSolvedCount(s, 1)).toBe(0);
    expect(shownLetters(s, 0).size).toBeGreaterThan(0);
    expect(shownLetters(s, 1).size).toBe(0);

    // Redaction hides seat 0's solved board from seat 1 while keeping seat 0's live word count public.
    const viewForSeat1 = redactCross(s, 1, false);
    expect(viewForSeat1.boards![0]!.every((v) => !v)).toBe(true);
    expect(seatSolvedCount(viewForSeat1, 0)).toBe(1);

    // Seat 1 solves word 0 and word 1 on their own board.
    s = applyMove(s, 1, { kind: 'word', e: 0, text: entries[0]!.answer }).state;
    s = applyMove(s, 1, { kind: 'word', e: 1, text: entries[1]!.answer }).state;
    expect(seatSolvedCount(s, 1)).toBe(2);

    // When the 15-minute clock expires, seat 1 wins with more words solved.
    const ended = onTimeout(s).state;
    expect(ended.result).toEqual({ kind: 'won', winners: [1] });
  });
});

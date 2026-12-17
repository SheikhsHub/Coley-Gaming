import { describe, expect, it } from 'vitest';
import { noticeFor } from '../src/games/uttt/UtttScreen';
import { utttRules, createState, applyMove } from '../src/games/uttt/rules';
import { seededRng } from '../src/engine/rng';
import { defaultProfile } from '../src/ui/players';

const profiles = [0, 1].map(defaultProfile);
const [a, b] = profiles.map((p) => p.name);

describe('Ultimate Tic Tac Toe notices (status line, never an overlay)', () => {
  it('words a mine, a timeout and a lost turn; nothing for a plain move', () => {
    expect(noticeFor([{ kind: 'place', seat: 0, cell: 4 }], profiles)).toBeNull();
    expect(noticeFor([{ kind: 'place', seat: 0, cell: 4 }, { kind: 'mine', seat: 0, cell: 4, trap: 'skip' }], profiles)).toEqual({ text: `Mine! ${a} loses their next turn.`, boom: 4 });
    expect(noticeFor([{ kind: 'timeout', seat: 1 }], profiles)!.text).toBe(`Time's up — ${b} loses the turn.`);
    expect(noticeFor([{ kind: 'place', seat: 1, cell: 9 }, { kind: 'skipped', seat: 0 }], profiles)!.text).toBe(`${a} sits this turn out.`);
  });
  it('after a skip mine, the next player may move at once and a second move by the same player is refused', () => {
    // A mine on square 40 (centre board, centre square); any of the three traps.
    let s = createState(2, [40]);
    s = applyMove(s, 0, 40, seededRng(1)).state; // 0 plays the mine
    // Whatever trap fired, the turn has already passed on: no waiting on animation.
    expect(utttRules.currentSeat(s)).toBe(1);
    expect(utttRules.legalMoves(s, 1).length).toBeGreaterThan(0);
    expect(utttRules.legalMoves(s, 0)).toEqual([]);
    expect(() => applyMove(s, 0, utttRules.legalMoves(s, 1)[0]!, seededRng(2))).toThrow('not your turn');
  });

  it('includes Ultimate Tic Tac Toe in the flagship lobby roster', async () => {
    const { FLAGSHIP_GAMES } = await import('../src/games/catalog');
    expect(FLAGSHIP_GAMES.some((g) => g.id === 'ultimate-ttt')).toBe(true);
  });
});

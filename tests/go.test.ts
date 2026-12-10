import { describe, expect, it } from 'vitest';
import {
  applyMove,
  chooseMove,
  coachTip,
  createState,
  goRules,
  group,
  KOMI,
  legalPlacements,
  onTimeout,
  score,
  type GoState,
} from '../src/games/go/rules';
import { seededRng } from '../src/engine/rng';

const N = 9;
const at = (r: number, c: number) => r * N + c;

/** Builds a 9×9 position from rows of '.', 'B', 'W'. */
function board(rows: string[], patch: Partial<GoState> = {}): GoState {
  const s = createState(9);
  rows.forEach((row, r) => [...row].forEach((ch, c) => (s.board[at(r, c)] = ch === 'B' ? 0 : ch === 'W' ? 1 : null)));
  return { ...s, ...patch };
}
const place = (point: number) => ({ kind: 'place' as const, point });
const PASS = { kind: 'pass' as const };

describe('setup', () => {
  it('offers 9, 13 and 19 boards; black moves first', () => {
    for (const size of [9, 13, 19] as const) {
      const s = goRules.setup(2, { size }, seededRng(1));
      expect(s.board).toHaveLength(size * size);
      expect(legalPlacements(s)).toHaveLength(size * size);
      expect(s.turn).toBe(0);
    }
  });
});

describe('capturing', () => {
  it('a stone with no liberties is captured', () => {
    const s = board(['.B.', 'BW.', '.B.']);
    const t = applyMove(s, 0, place(at(1, 2)));
    expect(t.state.board[at(1, 1)]).toBeNull();
    expect(t.state.captured).toEqual([1, 0]);
    expect(t.events.map((e) => e.kind)).toEqual(['place', 'capture']);
  });

  it('captures whole groups and edge stones', () => {
    const s = board(['WW.', 'BB.']);
    const t = applyMove(s, 0, place(at(0, 2)));
    expect(t.state.board[at(0, 0)]).toBeNull();
    expect(t.state.board[at(0, 1)]).toBeNull();
    expect(t.state.captured[0]).toBe(2);
  });

  it('suicide is not allowed, but capturing to make room is', () => {
    expect(legalPlacements(board(['.W', 'W.']))).not.toContain(at(0, 0));
    expect(legalPlacements(board(['.WB', 'WB.']))).toContain(at(0, 0));
  });

  it('counts liberties of a group', () => {
    const s = board(['BB.', '...']);
    expect(group(s.board, 9, at(0, 0)).liberties.size).toBe(3);
  });
});

describe('ko', () => {
  // Classic ko shape: black captures at the ko point, white may not retake at once.
  const ko = () =>
    board([
      '.BW.',
      'B.BW',
      '.BW.',
    ], { turn: 1 });
  it('forbids immediate recapture, allows it after a move elsewhere', () => {
    // White plays into the hole at (1,1), capturing black's (1,2).
    let s = applyMove(ko(), 1, place(at(1, 1))).state;
    expect(s.board[at(1, 2)]).toBeNull();
    // Black may not retake at (1,2) immediately.
    expect(legalPlacements(s)).not.toContain(at(1, 2));
    s = applyMove(s, 0, place(at(8, 8))).state;
    s = applyMove(s, 1, place(at(8, 0))).state;
    expect(legalPlacements(s)).toContain(at(1, 2));
  });
});

describe('passing and scoring', () => {
  it('two passes in a row end the game; a stone between resets', () => {
    let s = createState(9);
    s = applyMove(s, 0, PASS).state;
    expect(s.result.kind).toBe('playing');
    s = applyMove(s, 1, place(at(4, 4))).state;
    s = applyMove(s, 0, PASS).state;
    expect(s.result.kind).toBe('playing');
    s = applyMove(s, 1, PASS).state;
    expect(s.result.kind).toBe('won');
  });

  it('area scoring: stones plus surrounded empty points, komi to white', () => {
    // Black wall on column 3; white wall on column 5; column 4 is neutral.
    const rows = Array.from({ length: 9 }, () => '...B.W...');
    const sc = score(board(rows).board, 9);
    expect(sc.stones).toEqual([9, 9]);
    expect(sc.territory).toEqual([27, 27]);
    expect(sc.komi).toBe(KOMI);
    expect(sc.total).toEqual([36, 36 + KOMI]);
    expect(sc.owner[at(0, 4)]).toBeNull();
    expect(sc.owner[at(0, 0)]).toBe(0);
  });

  it('declares the higher total the winner', () => {
    const rows = Array.from({ length: 9 }, () => '.....BW..');
    let s = board(rows);
    s = applyMove(s, 0, PASS).state;
    s = applyMove(s, 1, PASS).state;
    expect(s.score!.total).toEqual([54, 27 + KOMI]);
    expect(s.result).toEqual({ kind: 'won', winners: [0] });
  });

  it('a timeout loses the turn but is not a pass', () => {
    let s = applyMove(createState(9), 0, PASS).state;
    s = onTimeout(s, 1).state;
    expect(s.turn).toBe(0);
    expect(s.passes).toBe(1);
    s = applyMove(s, 0, place(0)).state;
    expect(s.passes).toBe(0);
  });
});

describe('coaching', () => {
  it('points at a capture, then at a group to save', () => {
    const s = board(['.B.', 'BW.', '.B.']);
    expect(coachTip(s, 0).points).toEqual([at(1, 2)]);
    const t = board(['.W.', 'WB.', '.W.']);
    expect(coachTip(t, 0).points).toEqual([at(1, 2)]);
    expect(coachTip(t, 0).text).toMatch(/one liberty/);
  });
});

describe('computer opponent', () => {
  it('plays legal moves to a finished game at both levels on every size', () => {
    for (const size of [9, 13] as const) {
      for (const level of ['simple', 'challenging'] as const) {
        const r = seededRng(size);
        let s = goRules.setup(2, { size }, r);
        let n = 0;
        for (; n < size * size * 4 && s.result.kind === 'playing'; n++) {
          const m = chooseMove(s, s.turn, level, r);
          if (m.kind === 'place') expect(legalPlacements(s)).toContain(m.point);
          s = applyMove(s, s.turn, m).state;
        }
        expect(s.result.kind).toBe('won');
      }
    }
  });

  it('challenging captures when it can and saves a group in atari', () => {
    const r = seededRng(2);
    const s = board(['.B.', 'BW.', '.B.']);
    expect(chooseMove(s, 0, 'challenging', r)).toEqual(place(at(1, 2)));
    const t = board(['.W.', 'WB.', '.W.', '...']);
    expect(chooseMove(t, 0, 'challenging', r)).toEqual(place(at(1, 2)));
  });

  it('challenging beats simple on 9×9', () => {
    let wins = 0;
    for (let g = 0; g < 8; g++) {
      const r = seededRng(400 + g);
      let s = goRules.setup(2, { size: 9 }, r);
      const strong = g % 2;
      for (let n = 0; n < 400 && s.result.kind === 'playing'; n++) {
        s = applyMove(s, s.turn, chooseMove(s, s.turn, s.turn === strong ? 'challenging' : 'simple', r)).state;
      }
      if (s.result.kind === 'won' && s.result.winners[0] === strong) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(7);
  });
});

describe('go computer strength', () => {
  it('Challenging beats Simple in most 9×9 games, playing either colour', () => {
    let wins = 0;
    for (let g = 0; g < 6; g++) {
      const rng = seededRng(g + 1);
      const ch = g % 2;
      let s = createState(9);
      while (s.result.kind === 'playing') {
        s = applyMove(s, s.turn, chooseMove(s, s.turn, s.turn === ch ? 'challenging' : 'simple', rng)).state;
      }
      if (s.result.kind === 'won' && s.result.winners.includes(ch)) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  }, 60000);
});

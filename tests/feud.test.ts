import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { SURVEYS } from '../src/games/feud/surveys';
import { applyMove, boardSize, createState, feudRules, findAnswer, matchLevel, multOf, onTimeout, redactFeud, surveyOf, type FeudState } from '../src/games/feud/rules';

const r = () => seededRng(5);
const ans = (s: FeudState, i: number) => surveyOf(s).ans[i]!.t;

describe('Era Feud', () => {
  it('has clean surveys', () => {
    expect(SURVEYS.length).toBe(82);
    for (const sv of SURVEYS) {
      expect(sv.ans.length).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < sv.ans.length; i++) expect(sv.ans[i]!.p).toBeLessThanOrEqual(sv.ans[i - 1]!.p + 1);
    }
    expect(SURVEYS.some((sv) => sv.ans.some((a) => /Gyatt|Adin Ross|Dobrik/.test(a.t)))).toBe(false);
  });

  it('matches typed answers fairly', () => {
    expect(matchLevel('fresh prince', 'The Fresh Prince of Bel-Air')).toBe(1);
    expect(matchLevel('backstreet boyz', 'Backstreet Boys')).toBe(2);
    expect(matchLevel('notorious big', 'Biggie', 'Notorious B.I.G.')).toBe(2);
    expect(matchLevel('playstation', 'PlayStation 2')).toBe(0);
    expect(matchLevel('nintendo 64 console', 'Nintendo 64')).toBe(1);
    expect(matchLevel('pizza', 'Nintendo 64')).toBe(0);
  });

  it('every board answer names itself', () => {
    for (let d = 0; d < SURVEYS.length; d++) {
      const s = { deck: [d], idx: 0, level: 'hard' as const, found: SURVEYS[d]!.ans.map(() => null) };
      SURVEYS[d]!.ans.slice(0, 8).forEach((a, i) => expect(findAnswer(s, a.t), `${SURVEYS[d]!.q}: ${a.t}`).toBe(i));
    }
  });

  it('gives control to the top face-off answer, banks it, and hides face-off answers', () => {
    let s = createState(3, { rounds: 4, level: 'medium' }, r());
    expect(s.found).toHaveLength(boardSize(s));
    s = applyMove(s, 0, { kind: 'guess', text: ans(s, 3) }).state;
    expect(redactFeud(s, 1, false).guesses).toEqual([null, null, null]);
    s = applyMove(s, 1, { kind: 'guess', text: ans(s, 0) }).state;
    s = applyMove(s, 2, { kind: 'guess', text: 'zzz nothing' }).state;
    expect(s.phase).toBe('play');
    expect(s.controller).toBe(1);
    expect(s.found[0]).toBe(1);
    expect(s.found[3]).toBe(0);
    expect(s.bank).toBe(surveyOf(s).ans[0]!.p + surveyOf(s).ans[3]!.p);
    expect(feudRules.canMove!(s, 0)).toBe(false);
  });

  it('clears the board for the bank, or strikes out into a steal', () => {
    let s = createState(2, { rounds: 4, level: 'medium' }, r());
    s = applyMove(s, 0, { kind: 'guess', text: 'zzz' }).state;
    s = applyMove(s, 1, { kind: 'guess', text: 'qqq' }).state;
    // Nobody on the board: control rotates to seat 0 in round 1.
    expect(s.controller).toBe(0);
    for (let i = 0; i < boardSize(s); i++) s = applyMove(s, 0, { kind: 'guess', text: ans(s, i) }).state;
    expect(s.last!.how).toBe('clear');
    expect(s.scores[0]).toBe(surveyOf({ deck: s.deck, idx: 0 }).ans.slice(0, 6).reduce((n, a) => n + a.p, 0));
    expect(s.idx).toBe(1);

    s = applyMove(s, 0, { kind: 'guess', text: 'zzz' }).state;
    s = applyMove(s, 1, { kind: 'guess', text: ans(s, 2) }).state;
    expect(s.controller).toBe(1);
    const bank = s.bank;
    expect(() => applyMove(s, 1, { kind: 'guess', text: ans(s, 2) })).toThrow(/already/);
    for (let k = 0; k < 2; k++) s = applyMove(s, 1, { kind: 'guess', text: `wrong ${k}` }).state;
    s = onTimeout(s).state;
    expect(s.phase).toBe('steal');
    expect(s.misses).toHaveLength(3);
    s = applyMove(s, 0, { kind: 'guess', text: ans(s, 0) }).state;
    expect(s.last!.how).toBe('steal');
    expect(s.last!.winner).toBe(0);
    expect(s.last!.bank).toBe(bank + surveyOf({ deck: s.deck, idx: 1 }).ans[0]!.p);
  });

  it('multiplies the last two rounds', () => {
    expect([0, 1, 2, 3].map((idx) => multOf({ idx, total: 4 }))).toEqual([1, 1, 2, 3]);
  });

  it('plays a whole game of computers to a winner', () => {
    const rng = seededRng(9);
    let s = feudRules.setup(4, { rounds: 6, era: 'rotate', level: 'hard' }, rng);
    expect(new Set(s.deck.slice(0, 3).map((d) => SURVEYS[d]!.era)).size).toBe(3);
    let guard = 0;
    while (s.result.kind === 'playing' && guard++ < 2000) {
      const seat = feudRules.currentSeat(s)!;
      s = feudRules.applyMove(s, seat, feudRules.chooseMove(s, seat, 'simple', rng), rng).state;
    }
    expect(s.result.kind).toBe('won');
  });
});

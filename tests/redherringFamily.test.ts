import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { RH_PUZZLES } from '../src/games/redherring/puzzles';
import { LINK_POINTS, applyFamily, atOf, canMove, chooseFamily, createFamily, redHerringFamilyRules } from '../src/games/redherring/family';
import { isOnlineGame } from '../src/games/options';

const start = (n = 2) => createFamily(n, { puzzle: 'RH-001' }, seededRng(4));
const P = RH_PUZZLES[0]!;

describe('Red Herring Family mode', () => {
  it('gives the Link to whoever locks it first, worth more for harder Links', () => {
    const s = start();
    const t = applyFamily(s, 1, { kind: 'commit', words: P.links[3]!.words, at: atOf(s) }).state;
    expect(t.scores).toEqual([0, LINK_POINTS[3]]);
    expect(t.found).toEqual([{ link: 3, by: 1 }]);
    expect(t.order).toHaveLength(12);
    expect(() => applyFamily(t, 0, { kind: 'commit', words: P.links[0]!.words, at: atOf(s) })).toThrow(/Too late/);
  });

  it('charges a wrong four or a Red Herring only to the player who made it', () => {
    const s = start();
    const t = applyFamily(s, 0, { kind: 'commit', words: P.baits[0]!.words, at: atOf(s) });
    expect(t.events.some((e) => e.kind === 'bait' && e.seat === 0)).toBe(true);
    expect(t.state.left).toEqual([3, 4]);
    const again = applyFamily(t.state, 0, { kind: 'commit', words: P.baits[0]!.words, at: atOf(t.state) });
    expect(again.state.left).toEqual([3, 4]);
  });

  it('sits a player out at zero Assumptions and ends when everyone is out, showing the rest', () => {
    let s = start();
    const words = P.tiles.map((t) => t.w);
    const wrong = [0, 1, 2, 3].map((k) => [words[k]!, words[k + 4]!, words[k + 8]!, words[k + 12]!]);
    const isLink = (w: string[]) => P.links.some((l) => l.words.every((x) => w.includes(x)));
    expect(wrong.some(isLink)).toBe(false);
    for (const w of wrong) s = applyFamily(s, 0, { kind: 'commit', words: w, at: atOf(s) }).state;
    expect(canMove(s, 0)).toBe(false);
    expect(s.result.kind).toBe('playing');
    for (const w of wrong) s = applyFamily(s, 1, { kind: 'commit', words: w, at: atOf(s) }).state;
    expect(s.result.kind).toBe('won');
    expect(s.found.every((f) => f.by === null)).toBe(true);
  });

  it('ends with the highest score winning when every Link is found', () => {
    let s = start(3);
    P.links.forEach((l, i) => (s = applyFamily(s, i % 3, { kind: 'commit', words: l.words, at: atOf(s) }).state));
    expect(s.result).toEqual({ kind: 'won', winners: [0] });
    expect(s.scores).toEqual([LINK_POINTS[0]! + LINK_POINTS[3]!, LINK_POINTS[1], LINK_POINTS[2]]);
  });

  it('lets computers finish any board, and plays in rooms', () => {
    const rng = seededRng(7);
    for (const p of RH_PUZZLES.slice(0, 10)) {
      let s = createFamily(3, { puzzle: p.id }, rng);
      for (let k = 0; k < 200 && s.result.kind === 'playing'; k++) {
        const seat = redHerringFamilyRules.currentSeat(s)!;
        s = applyFamily(s, seat, chooseFamily(s, seat, 'challenging', rng)).state;
      }
      expect(s.result.kind, p.id).toBe('won');
    }
    expect(isOnlineGame('redherring')).toBe(true);
  });
});

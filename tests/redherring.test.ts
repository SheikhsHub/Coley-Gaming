import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { GLYPHS } from '../src/games/redherring/glyphs';
import { glyphForTile } from '../src/games/redherring/wordGlyph';
import { RH_PUZZLES } from '../src/games/redherring/puzzles';
import { MAX_ASSUMPTIONS, commit, maxLinkOverlap, missFeedback, nextPuzzle, reveal, revealsLeft, start, type Progress } from '../src/games/redherring/game';
import { GAMES } from '../src/games/catalog';

const r = () => seededRng(3);
const at = (id: string) => RH_PUZZLES.findIndex((p) => p.id === id);

describe('Red Herring puzzles', () => {
  it('has thirty boards, ten per tier', () => {
    expect(RH_PUZZLES).toHaveLength(90);
    for (const lv of [1, 2, 3]) expect(RH_PUZZLES.filter((p) => p.level === lv)).toHaveLength(30);
    expect(new Set(RH_PUZZLES.map((p) => p.id)).size).toBe(90);
  });

  it('splits sixteen words into four Links of four, with baits that cross two Links', () => {
    for (const p of RH_PUZZLES) {
      const words = p.tiles.map((t) => t.w);
      expect(new Set(words).size, p.id).toBe(16);
      const linked = p.links.flatMap((l) => l.words);
      expect(p.links.every((l) => l.words.length === 4), p.id).toBe(true);
      expect([...linked].sort(), p.id).toEqual([...words].sort());
      expect(p.baits.length, p.id).toBeGreaterThan(0);
      for (const b of p.baits) {
        expect(b.words.every((w) => words.includes(w)), `${p.id} ${b.title}`).toBe(true);
        const crosses = new Set(b.words.map((w) => p.links.findIndex((l) => l.words.includes(w)))).size;
        expect(crosses, `${p.id} ${b.title}`).toBeGreaterThanOrEqual(2);
        expect(b.why.length).toBeGreaterThan(20);
      }
    }
  });

  it('gives every anchor two glyphs, two senses and real targets, and never names its own Link at rest', () => {
    for (const p of RH_PUZZLES) {
      const words = p.tiles.map((t) => t.w);
      for (const t of p.tiles.filter((x) => x.e)) {
        expect(t.g!.every((g) => GLYPHS[g]), `${p.id} ${t.w}`).toBe(true);
        expect(t.s!.every(Boolean), `${p.id} ${t.w}`).toBe(true);
        expect(t.e!.every((w) => words.includes(w) && w !== t.w), `${p.id} ${t.w}`).toBe(true);
        const own = p.links.find((l) => l.words.includes(t.w))!.title.toLowerCase();
        expect(own.includes(t.s![0].toLowerCase()), `${p.id} ${t.w} gives away ${own}`).toBe(false);
      }
      // Plain words carry no sense tag that could give the answer away.
      expect(p.tiles.filter((x) => !x.e).every((x) => !x.s && !x.g), p.id).toBe(true);
    }
  });

  it('stays family-safe', () => {
    const text = JSON.stringify(RH_PUZZLES).toLowerCase();
    for (const bad of ['beer', 'pint', '"keg"', 'brewery', 'redis', 'yaml', 'memcached']) expect(text.includes(bad), bad).toBe(false);
  });

  it('is featured beside Sketch It, solo for one and Family for two to four', () => {
    const g = GAMES.find((x) => x.id === 'redherring')!;
    expect(g.featured).toBe('second');
    expect([g.minPlayers, g.maxPlayers]).toEqual([1, 4]);
  });
});

describe('Red Herring play', () => {
  it('locks a Link, then wins when all four are found', () => {
    let s = start(0, r());
    const p = RH_PUZZLES[0]!;
    for (const [i, l] of p.links.entries()) {
      const t = commit(s, l.words);
      expect(t.verdict).toEqual({ kind: 'link', link: i });
      s = t.state;
    }
    expect(s.status).toBe('won');
    expect(s.left).toBe(MAX_ASSUMPTIONS);
  });

  it('springs the Red Herring, costs an Assumption, and a repeat is free', () => {
    const s = start(0, r());
    const bait = RH_PUZZLES[0]!.baits[0]!.words;
    const t = commit(s, bait);
    expect(t.verdict.kind).toBe('bait');
    expect(t.state.left).toBe(MAX_ASSUMPTIONS - 1);
    const again = commit(t.state, [...bait].reverse());
    expect(again.verdict.kind).toBe('repeat');
    expect(again.state.left).toBe(MAX_ASSUMPTIONS - 1);
  });

  it('says when three of four share a Link', () => {
    const p = RH_PUZZLES[0]!;
    const s = start(0, r());
    const guess = [...p.links[1]!.words.slice(0, 3), p.links[3]!.words[0]!];
    const isBait = p.baits.some((b) => b.words.every((w) => guess.includes(w)));
    expect(commit(s, guess).verdict.kind).toBe(isBait ? 'bait' : 'close');
  });

  it('ends after three wrong fours and shows every Link', () => {
    const p = RH_PUZZLES[at('RH-010')]!;
    let s = start(at('RH-010'), r());
    const words = p.tiles.map((t) => t.w);
    const wrong = [0, 1, 2].map((k) => [words[k]!, words[k + 4]!, words[k + 8]!, words[k + 12]!]);
    for (const w of wrong) s = commit(s, w).state;
    expect(s.status).toBe('lost');
    expect([...s.solved].sort()).toEqual([0, 1, 2, 3]);
    expect(s.found).toBe(0);
    expect(() => commit(s, wrong[0]!)).toThrow();
  });

  it('unlocks 1 reveal in Apprentice, 2 in Tactician, and 3 in Grandmaster after the first Link is solved', () => {
    const appIdx = RH_PUZZLES.findIndex((p) => p.level === 1);
    const tacIdx = RH_PUZZLES.findIndex((p) => p.level === 2);
    const gmIdx = RH_PUZZLES.findIndex((p) => p.level === 3);

    // Locked before the first combo (Link) is solved.
    const appStart = start(appIdx, () => 0.5);
    const tacStart = start(tacIdx, () => 0.5);
    const gmStart = start(gmIdx, () => 0.5);
    expect(revealsLeft(appStart)).toBe(0);
    expect(revealsLeft(tacStart)).toBe(0);
    expect(revealsLeft(gmStart)).toBe(0);
    expect(reveal(appStart, appStart.order[0]!)).toBeNull();

    // Solve the first Link in each tier to earn that tier's reveals.
    const appAfter1 = commit(appStart, RH_PUZZLES[appIdx]!.links[0]!.words).state;
    const tacAfter1 = commit(tacStart, RH_PUZZLES[tacIdx]!.links[0]!.words).state;
    const gmAfter1 = commit(gmStart, RH_PUZZLES[gmIdx]!.links[0]!.words).state;
    expect(revealsLeft(appAfter1)).toBe(1);
    expect(revealsLeft(tacAfter1)).toBe(2);
    expect(revealsLeft(gmAfter1)).toBe(3);

    // Apprentice: 1 reveal after Link 0; plain remaining word uses it up without flipping.
    const plainWord = RH_PUZZLES[appIdx]!.tiles.find((t) => !t.s && appAfter1.order.includes(t.w))!.w;
    const plain = reveal(appAfter1, plainWord)!;
    expect(plain.flipped).toBe(false);
    expect(revealsLeft(plain.state)).toBe(0);
    expect(plain.state.used).toEqual([plainWord]);
    expect(plain.state.order).toEqual(appAfter1.order);
    expect(reveal(plain.state, plain.state.order.find((w) => w !== plainWord)!)).toBeNull();

    // Tactician (2 reveals): solve a link that leaves a two-meaning anchor on the board, then flip it.
    const tacPuzzle = RH_PUZZLES[tacIdx]!;
    const tacLinkWithRemainingAnchor = tacPuzzle.links.find((l) =>
      tacPuzzle.tiles.some((t) => t.s?.[1] && !l.words.includes(t.w)),
    )!;
    const tacSolved1 = commit(tacStart, tacLinkWithRemainingAnchor.words).state;
    const anchor = tacPuzzle.tiles.find((t) => t.s?.[1] && tacSolved1.order.includes(t.w))!.w;
    const two = reveal(tacSolved1, anchor)!;
    expect(two.flipped).toBe(true);
    expect(two.state.used).toEqual([anchor]);
    expect(revealsLeft(two.state)).toBe(1);
    expect(reveal(two.state, anchor)).toBeNull();
    expect(MAX_ASSUMPTIONS).toBe(3);
  });

  it('opens the next unplayed puzzle, then the next unsolved one', () => {
    expect(nextPuzzle({})).toBe(0);
    expect(nextPuzzle({ 'RH-001': { result: 'won', left: 3 } })).toBe(1);
    const all: Progress = Object.fromEntries(RH_PUZZLES.map((p) => [p.id, { result: 'won' as const, left: 3 }]));
    all['RH-005'] = { result: 'lost', left: 0 };
    expect(nextPuzzle(all)).toBe(at('RH-005'));
  });

  it('assigns a valid line-art glyph to every tile across all 90 puzzles', () => {
    for (const p of RH_PUZZLES) {
      for (const t of p.tiles) {
        const resting = glyphForTile(t, false);
        expect(GLYPHS[resting], `${p.id} ${t.w} resting`).toBeTruthy();
        if (t.g?.[1]) {
          const flipped = glyphForTile(t, true);
          expect(flipped).toBe(t.g[1]);
          expect(GLYPHS[flipped], `${p.id} ${t.w} flipped`).toBeTruthy();
        }
      }
    }
  });

  it('reports tier-specific wrong-guess feedback and commit match counts', () => {
    expect(missFeedback(1, 3)).toEqual({ title: '3 Out Of 4', text: '' });
    expect(missFeedback(1, 2)).toEqual({ title: 'Half Way There', text: '' });
    expect(missFeedback(1, 1)).toEqual({ title: 'Not Even Close', text: '' });
    expect(missFeedback(2, 3)).toEqual({ title: '3 out of 4', text: '' });
    expect(missFeedback(2, 2)).toEqual({ title: 'False assumption', text: 'Those four don’t form a Link.' });
    expect(missFeedback(3, 2)).toEqual({ title: 'Wrong, think it through', text: '' });
    expect(missFeedback(3, 1)).toEqual({ title: 'False assumption', text: 'Those four don’t form a Link.' });

    const p = RH_PUZZLES[0]!;
    const s = start(0, r());
    const [a, b, c] = p.links[0]!.words;
    const [d] = p.links[1]!.words;
    const res = commit(s, [a!, b!, c!, d!]);
    expect(res.verdict).toEqual({ kind: 'close', match: 3 });
    expect(maxLinkOverlap(p, [], [a!, p.links[1]!.words[0]!, p.links[2]!.words[0]!, p.links[3]!.words[0]!])).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/engine/rng';
import { RH_PUZZLES } from '../src/games/redherring/puzzles';
import { applyTable, canMove, chooseTable, createTable, leaders, puzzlesOfLevel, redHerringTableRules, redactTable, type TableState } from '../src/games/redherring/table';
import { ONLINE_GAMES } from '../src/online/registry';
import { GAMES, gameById } from '../src/games/catalog';
import { isOnlineGame, redHerringLevel } from '../src/games/options';
import { soundFor } from '../src/games/redherring/RedHerringTableScreen';

const P = RH_PUZZLES[0]!;
const start = (n = 2) => createTable(n, { puzzle: 'RH-001' }, seededRng(4));
const play = (s: TableState, seat: number, words: string[]) => applyTable(s, seat, { kind: 'commit', words });
const words = P.tiles.map((t) => t.w);
const wrong = [0, 1, 2, 3].map((k) => [words[k]!, words[k + 4]!, words[k + 8]!, words[k + 12]!]);
const solveAll = (s: TableState, seat: number) => P.links.reduce((t, l) => play(t, seat, l.words).state, s);

describe('Red Herring Table mode: rules', () => {
  it('gives every player their own board of the same words', () => {
    const s = start(3);
    expect(s.boards.map((b) => b.order)).toEqual([s.boards[0]!.order, s.boards[0]!.order, s.boards[0]!.order]);
    const t = play(s, 1, P.links[0]!.words).state;
    expect(t.boards[1]!.solved).toEqual([0]);
    expect(t.boards[1]!.order).toHaveLength(12);
    expect(t.boards[0]!.order).toHaveLength(16);
    expect(play(t, 0, P.links[0]!.words).state.boards[0]!.solved).toEqual([0]);
  });

  it('first to solve all four Links wins at once', () => {
    let s = start(2);
    s = play(s, 0, wrong[0]!).state;
    s = solveAll(s, 1);
    expect(s.result).toEqual({ kind: 'won', winners: [1] });
  });

  it('with no finisher, ends when everyone is out and the most Links wins', () => {
    let s = start(2);
    for (const i of [0, 1]) s = play(s, 0, P.links[i]!.words).state;
    s = play(s, 1, P.links[0]!.words).state;
    const rest = words.filter((w) => !P.links[0]!.words.includes(w) && !P.links[1]!.words.includes(w));
    const rest1 = words.filter((w) => !P.links[0]!.words.includes(w));
    const bad = (pool: string[]) => [[0, 2, 4, 6], [1, 3, 5, 7], [0, 1, 4, 5], [2, 3, 6, 7]].map((ix) => ix.map((k) => pool[k]!));
    const isLink = (w: string[]) => P.links.some((l) => l.words.every((x) => w.includes(x)));
    expect(bad(rest).some(isLink) || bad(rest1).some(isLink)).toBe(false);
    for (const w of bad(rest)) if (canMove(s, 0)) s = play(s, 0, w).state;
    expect(canMove(s, 0)).toBe(false);
    for (const w of bad(rest1)) if (s.result.kind === 'playing') s = play(s, 1, w).state;
    expect(s.result).toEqual({ kind: 'won', winners: [0] });
  });

  it('breaks a tie on Links with the Assumptions left', () => {
    let s = start(2);
    for (const i of [0, 1]) s = play(s, 0, P.links[i]!.words).state;
    for (const i of [0, 1]) s = play(s, 1, P.links[i]!.words).state;
    const rest = words.filter((w) => !P.links[0]!.words.includes(w) && !P.links[1]!.words.includes(w));
    s = play(s, 1, [0, 2, 4, 6].map((k) => rest[k]!)).state;
    expect(leaders(s)).toEqual([0]);
  });

  it('marks who fell for the Red Herring', () => {
    const t = play(start(2), 0, P.baits[0]!.words);
    expect(t.state.boards[0]!.fell).toEqual([0]);
    expect(t.state.boards[0]!.left).toBe(2);
    expect(t.state.boards[1]!.fell).toEqual([]);
    expect(t.events.map((e) => e.kind)).toEqual(['miss']);
  });

  it('puts the reveal and its sound on the finishing move', () => {
    let s = play(start(2), 0, P.baits[0]!.words).state;
    for (const l of P.links.slice(0, 3)) s = play(s, 1, l.words).state;
    const last = play(s, 1, P.links[3]!.words);
    const e = last.events.find((x) => x.kind === 'reveal')!;
    expect(e.winners).toEqual([1]);
    expect(e.fell).toEqual([0]);
    expect(soundFor(e, 1)).toBe('surprise');
    expect(soundFor({ kind: 'reveal', winners: [1], fell: [] }, 0)).toBe('win');
  });

  it('sits a player out at zero Assumptions; a repeat costs nothing', () => {
    let s = start(2);
    s = play(s, 0, wrong[0]!).state;
    expect(play(s, 0, wrong[0]!).state.boards[0]!.left).toBe(2);
    for (const w of wrong.slice(1, 3)) s = play(s, 0, w).state;
    expect(canMove(s, 0)).toBe(false);
    expect(s.result.kind).toBe('playing');
    expect(() => play(s, 0, wrong[0]!)).toThrow();
  });

  it('lets computers finish any board', () => {
    const rng = seededRng(7);
    for (const p of RH_PUZZLES.slice(0, 10)) {
      let s = createTable(3, { puzzle: p.id }, rng);
      for (let k = 0; k < 300 && s.result.kind === 'playing'; k++) {
        const seat = redHerringTableRules.currentSeat(s)!;
        s = applyTable(s, seat, chooseTable(s, seat, 'challenging', rng)).state;
      }
      expect(s.result.kind, p.id).toBe('won');
    }
  });
});

describe('Red Herring Table mode: privacy', () => {
  it('shows others only Links solved and Assumptions left, never which or what they tried', () => {
    let s = start(3);
    s = play(s, 1, P.links[2]!.words).state;
    s = play(s, 1, P.baits[0]!.words).state;
    const view = redactTable(s, 0, false);
    expect(view.boards[1]!.solved).toEqual([-1]);
    expect(view.boards[1]!.left).toBe(2);
    expect(view.boards[1]!.tried).toEqual([]);
    expect(view.boards[1]!.fell).toEqual([]);
    expect(view.boards[1]!.note).toBeNull();
    expect(view.boards[1]!.order).toEqual([]);
    expect(JSON.stringify(view.boards[1])).not.toContain(P.links[2]!.words[0]!);
    // Your own board is whole; a table screen (no seat) sees no private data at all.
    expect(view.boards[0]).toEqual(s.boards[0]);
    expect(redactTable(s, null, false).boards.every((b) => b.tried.length === 0 && b.fell.length === 0)).toBe(true);
  });

  it('opens everything when the round is over', () => {
    let s = play(start(2), 0, P.baits[0]!.words).state;
    s = solveAll(s, 1);
    expect(redactTable(s, 1, true).boards[0]!.fell).toEqual([0]);
    expect(redactTable(s, 1, true)).toBe(s);
  });

  it('keeps events free of Link and bait detail, since every phone receives them', () => {
    const s = start(2);
    for (const move of [P.links[1]!.words, P.baits[0]!.words, wrong[0]!]) {
      const events = play(s, 0, move).events;
      for (const e of events) {
        expect(Object.keys(e).sort().every((k) => ['kind', 'seat'].includes(k)), e.kind).toBe(true);
        expect(['bait', 'close']).not.toContain(e.kind);
      }
    }
  });

  it('is wired as a room game that redacts through the registry', () => {
    expect(isOnlineGame('redherring')).toBe(true);
    const g = ONLINE_GAMES.redherring;
    const s = play(start(2), 1, P.links[0]!.words).state;
    expect((g.redact(s, 0, false) as TableState).boards[1]!.solved).toEqual([-1]);
    expect(g.concurrent).toBe(true);
  });
});

describe('Red Herring Table mode: level', () => {
  it('has ten puzzles at each level and picks only from the host’s level', () => {
    for (const level of [1, 2, 3] as const) {
      expect(puzzlesOfLevel(level)).toHaveLength(30);
      const rng = seededRng(level);
      for (let k = 0; k < 20; k++) expect(RH_PUZZLES[createTable(2, { level }, rng).p]!.level).toBe(level);
    }
  });

  it('maps the host’s setting to a level and builds room options from it', () => {
    expect(redHerringLevel('apprentice')).toBe(1);
    expect(redHerringLevel('tactician')).toBe(2);
    expect(redHerringLevel('grandmaster')).toBe(3);
    expect(redHerringLevel('nonsense')).toBe(1);
    const opts = ONLINE_GAMES.redherring.options({ settings: { level: 'grandmaster' } } as never) as { level: number };
    expect(opts.level).toBe(3);
    const t = redHerringTableRules.setup(2, opts as never, seededRng(9));
    expect(RH_PUZZLES[t.p]!.level).toBe(3);
  });

  it('offers the three suite difficulty names in the catalog, untimed', () => {
    const g = gameById('redherring')!;
    expect(g.settings![0]!.id).toBe('level');
    expect(g.settings![0]!.options.map((o) => o.label)).toEqual(['Apprentice', 'Tactician', 'Grandmaster']);
    expect(g.selfPaced).toBe(true);
    expect(GAMES).toHaveLength(25);
  });
});

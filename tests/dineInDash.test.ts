import { describe, expect, it } from 'vitest';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import { DASH_PUZZLES, dashPuzzle } from '../src/games/settable/dashPuzzles';
import { createDash, DASH_DURATION_MS, DASH_ROOM_COUNTDOWN_MS, dashBonus, dashStatus, expireDash, playDash, type DashRace, type DashView } from '../src/games/settable/dashRules';
import { matches, start, status, takeTurn, type Slide } from '../src/games/settable/rules';
import type { RoomResponse } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';

const routes = [
  ['c1-', 'r1-'], ['c4-', 'r2-', 'c2-'], ['c3-', 'r3-', 'c2-', 'r4+'], ['r3+', 'c1+'],
  ['c2+', 'r3+', 'c2+'], ['r1-', 'c2-', 'c1+', 'r4-'], ['c3-', 'c2+'], ['r2+', 'r1-', 'r0+'],
  ['r3+', 'c2+', 'r0-', 'c3-'], ['r2+', 'c2-'], ['r3+', 'c3-', 'c4+'], ['r2-', 'c2+', 'c2-', 'r4+'],
  ['r2-', 'c2+'], ['c4+', 'r1-', 'r4+'], ['c4-', 'c1+', 'c2+', 'r4+'], ['r4+', 'r2+'],
];

function slide(code: string): Slide {
  return { axis: code[0] === 'c' ? 'column' : 'row', line: Number(code[1]), delta: code[2] === '+' ? 1 : -1 };
}

function scoringSlide(player: NonNullable<DashView['player']>) {
  for (const axis of ['column', 'row'] as const) {
    for (let line = 0; line < 6; line++) {
      for (const delta of [-1, 1] as const) {
        const attempt = { axis, line, delta };
        const turn = takeTurn(player.table, attempt, { unlimited: true });
        const bonus = dashBonus(Math.max(0, ...(turn?.cascades.map((step) => step.longest) ?? [])));
        if (bonus) return { slide: attempt, bonus };
      }
    }
  }
  return null;
}

function view(result: RoomResponse) {
  if (!result.ok) throw new Error(result.error);
  return result.view;
}

describe('Dine-In Dash', () => {
  it('ships only solvable six-wide tables and has real four-, five- and six-tile matches', () => {
    const runs = new Set<number>();
    expect(DASH_PUZZLES).toHaveLength(routes.length);
    DASH_PUZZLES.forEach((entry, index) => {
      let table = start({ ...entry, title: 'Dash', moves: 1 });
      expect(table.board).toHaveLength(36);
      expect(matches(table.board)).toEqual([]);
      for (const move of routes[index]!) {
        const turn = takeTurn(table, slide(move), { unlimited: true })!;
        expect(turn).toBeTruthy();
        const longest = Math.max(...turn.cascades.map((step) => step.longest));
        if (longest >= 4) runs.add(longest);
        table = turn.next;
      }
      expect(status(table)).toBe('won');
    });
    expect([...runs].sort()).toEqual([4, 5, 6]);
    expect([3, 4, 5, 6].map(dashBonus)).toEqual([0, 10, 15, 30]);
  });

  it('opens the same next table for each racer and earns time only once per slide', () => {
    let race = createDash(2, 8, 1000);
    const opening = dashPuzzle(race.seed, 0);
    const index = DASH_PUZZLES.findIndex((entry) => entry.seed === opening.seed);
    const apply = (race: DashRace, seat: number, move: string) => {
      const player = race.players[seat]!;
      return playDash(race, seat, { startsAt: race.startsAt, sequence: player.sequence, slide: slide(move) }, 1000)!;
    };
    for (const move of routes[index]!) race = apply(race, 0, move);
    expect(race.players[0]!.tables).toBe(1);
    expect(race.players[0]!.table).toEqual(start(dashPuzzle(race.seed, 1)));
    expect(race.players[1]!.table).toEqual(start(opening));
    expect(race.players[1]!.deadline).toBe(1000 + DASH_DURATION_MS);
    for (const move of routes[index]!) race = apply(race, 1, move);
    expect(race.players[0]).toEqual(race.players[1]);

    // Pick a certified route with a six in a row to check the precise clock gain.
    const fixture = DASH_PUZZLES[4]!;
    const openingTable = start({ ...fixture, moves: 1, title: 'Dash' });
    let custom = createDash(1, 8, 0);
    custom.players[0] = { ...custom.players[0]!, table: openingTable, goals: openingTable.needs };
    let sawSix = false;
    for (const step of routes[4]!) {
      const before = custom.players[0]!;
      custom = playDash(custom, 0, { startsAt: 0, sequence: before.sequence, slide: slide(step) }, 0)!;
      const after = custom.players[0]!;
      if (after.last?.longest === 6) {
        sawSix = true;
        expect(after.deadline - before.deadline).toBe(30_000);
      }
    }
    expect(sawSix).toBe(true);
    expect(dashStatus(expireDash(race, Infinity))).toEqual({ kind: 'won', winners: [0, 1] });
  });

  it('synchronizes four separate room seats and enforces private clocks and stale moves', async () => {
    let now = 100_000;
    // Find a starting seed with a scoring slide so the host can outlive the other three.
    let seed = 1;
    while (!scoringSlide(createDash(1, seed, 0).players[0]!)) seed++;
    const store = memoryStore();
    const random = seededRng(7);
    let draws = 0;
    const service = createRoomService(store, { now: () => now, rng: () => (++draws === 6 ? seed / 2 ** 32 : random()) });
    const host = view(await service.handle('a', { action: 'create', name: 'Ada', config: {
      game: 'settable', seats: ['remote', 'remote'], profiles: [defaultProfile(0), defaultProfile(1)], timerOn: false,
    } }));
    const code = host.code;
    expect(await service.handle('a', { action: 'start', code })).toMatchObject({ ok: false });
    for (const guest of ['b', 'c', 'd']) view(await service.handle(guest, { action: 'join', code, name: guest.toUpperCase() }));
    expect(await service.handle('e', { action: 'join', code, name: 'E' })).toMatchObject({ ok: false });
    for (const user of ['a', 'b', 'c', 'd']) view(await service.handle(user, { action: 'ready', code, ready: true }));
    const opened = view(await service.handle('a', { action: 'start', code }));
    const dash = opened.game as DashView;
    expect(dash.startsAt).toBe(now + DASH_ROOM_COUNTDOWN_MS);
    expect(dash.standings.map((p) => p.deadline)).toEqual(Array(4).fill(dash.startsAt + DASH_DURATION_MS));
    expect(opened.game).not.toHaveProperty('seed');
    for (const guest of ['b', 'c', 'd']) {
      expect(view(await service.handle(guest, { action: 'view', code })).game).toEqual(dash);
    }
    const scoring = scoringSlide(dash.player!)!;
    const move = { ...scoring, startsAt: dash.startsAt, sequence: 0 };
    expect(await service.handle('a', { action: 'move', code, version: opened.version, move })).toMatchObject({ ok: false });
    now = dash.startsAt;
    const results = await Promise.all(['a', 'b'].map((user) => service.handle(user, {
      action: 'move', code, version: opened.version, move,
    })));
    for (const result of results) expect((view(result).game as DashView).player!.sequence).toBe(1);
    expect(await service.handle('a', { action: 'move', code, version: opened.version, move })).toMatchObject({ ok: false });
    now += DASH_DURATION_MS;
    const ticked = view(await service.handle('c', { action: 'tick', code }));
    const standings = (ticked.game as DashView).standings;
    expect(standings.map((p) => p.finished)).toEqual([false, false, true, true]);
    expect(ticked.deadline).toBe(now + scoring.bonus * 1000);
    expect(await service.handle('c', { action: 'move', code, version: ticked.version, move })).toMatchObject({ ok: false });
    now += scoring.bonus * 1000;
    const final = view(await service.handle('a', { action: 'tick', code }));
    expect(final.phase).toBe('over');
    expect(final.status).toEqual({ kind: 'won', winners: [0, 1] });
    const replay = view(await service.handle('a', { action: 'start', code }));
    now += DASH_ROOM_COUNTDOWN_MS;
    expect(await service.handle('a', { action: 'move', code, version: replay.version, move })).toMatchObject({ ok: false });
  });
});

import { createRoomService, memoryStore, COMPUTER_DELAY_MS } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import { ONLINE_GAMES, HIDDEN_CARD } from '../src/online/registry';
import type { GoFishState } from '../src/games/gofish/rules';
import type { OnlineGameId, RoomConfig, RoomResponse, SeatView } from '../src/online/protocol';
import { defaultProfile } from '../src/ui/players';
import type { StashState } from '../src/games/stash/rules';
import type { SpadesState } from '../src/games/spades/rules';
import type { UtttState } from '../src/games/uttt/rules';
import type { CheckersState } from '../src/games/checkers/rules';
import { NOT_VOTED, VOTE_HIDDEN, type ImposterState } from '../src/games/imposter/rules';
import type { MysteryState } from '../src/games/mystery/rules';
import type { SketchRoomState } from '../src/games/sketch/room';
import { promptKey } from '../src/games/sketch/words';

function setup() {
  let t = 1_000_000;
  const store = memoryStore();
  const clock = { advance: (ms: number) => (t += ms) };
  const svc = createRoomService(store, { now: () => t, rng: seededRng(7) });
  const readyAll = async (code: string) => {
    const room = store.rooms.get(code.toUpperCase());
    if (!room) return;
    for (const m of room.members) {
      if (m.seat < 100 && !m.ready) ok(await svc.handle(m.userId, { action: 'ready', code: room.code, ready: true }));
    }
  };
  return { store, svc, clock, readyAll };
}

const ok = (r: RoomResponse): SeatView => {
  if (!r.ok) throw new Error(r.error);
  return r.view;
};

function config(game: RoomConfig['game'], seats: RoomConfig['seats'], extra: Partial<RoomConfig> = {}): RoomConfig {
  return { game, seats, profiles: seats.map((_, i) => defaultProfile(i)), timerOn: true, ...extra };
}

describe('online rooms', () => {
  it('shares a lobby token change and carries it into the selected game', async () => {
    const { svc, readyAll } = setup();
    const { code } = ok(await svc.handle('host', { action: 'open', name: 'Maya' }));
    await svc.handle('guest', { action: 'join', code, name: 'Devon' });
    const change = { action: 'identity', code, icon: 'crown', colour: 'heather' } as const;
    const guest = ok(await svc.handle('guest', change));
    expect(guest.config.profiles[1]).toEqual({ name: 'Devon', icon: 'crown', colour: 'heather' });
    const host = ok(await svc.handle('host', { action: 'view', code }));
    expect(host.config.profiles).toEqual(guest.config.profiles);
    expect(await svc.handle('stranger', change)).toMatchObject({ ok: false });
    expect(await svc.handle('guest', { ...change, colour: 'pink' })).toMatchObject({ ok: false });
    const switched = ok(await svc.handle('host', { action: 'switch', code, config: { game: 'checkers' } }));
    expect(switched.config.profiles[1]).toEqual(guest.config.profiles[1]);
    await readyAll(code);
    ok(await svc.handle('host', { action: 'start', code }));
    expect(await svc.handle('guest', { ...change, icon: 'controller' })).toMatchObject({ ok: false });
  });

  it('creates a room, lets people join by code, and rejoins the same seat', async () => {
    const { svc } = setup();
    const v = ok(await svc.handle('host', { action: 'create', config: config('morris', ['remote', 'remote']), name: 'Jordan' }));
    expect(v.code).toMatch(/^[A-Z2-9]{5}$/);
    expect(v.phase).toBe('lobby');
    const j = ok(await svc.handle('guest', { action: 'join', code: v.code.toLowerCase(), name: '  Aunt  Bev ' }));
    expect(j.members.map((m) => [m.seat, m.name])).toEqual([[0, 'Jordan'], [1, 'Aunt Bev']]);
    expect(j.config.profiles[1]!.name).toBe('Aunt Bev');
    const again = ok(await svc.handle('guest', { action: 'join', code: v.code, name: 'Other name' }));
    expect(again.members).toHaveLength(2);
    const full = await svc.handle('stranger', { action: 'join', code: v.code, name: 'X' });
    expect(full).toEqual({ ok: false, error: 'This room is full.' });
  });

  it('rejects bad input with plain messages', async () => {
    const { svc } = setup();
    expect(await svc.handle('a', { action: 'join', code: 'NOPE!', name: 'x' })).toMatchObject({ ok: false });
    expect(await svc.handle('a', { action: 'join', code: 'ABCDE', name: 'x' })).toMatchObject({ ok: false, error: expect.stringContaining('No room') });
    expect(await svc.handle('a', { action: 'create', config: config('morris', ['remote', 'remote']), name: '   ' })).toMatchObject({ ok: false });
    expect(await svc.handle('a', { action: 'create', config: { ...config('morris', ['remote', 'remote']), game: 'holdem' as never }, name: 'A' })).toMatchObject({ ok: false });
    expect(await svc.handle('a', { action: 'create', config: config('morris', ['simple', 'simple']), name: 'A' })).toMatchObject({ ok: false });
    expect(await svc.handle('a', { action: 'create', config: config('morris', ['remote', 'remote', 'remote']), name: 'A' })).toMatchObject({ ok: false });
  });

  it('only the host starts, and only once everyone has joined', async () => {
    const { svc, readyAll } = setup();
    const v = ok(await svc.handle('host', { action: 'create', config: config('go', ['remote', 'remote'], { variant: '9' }), name: 'A' }));
    expect(await svc.handle('host', { action: 'start', code: v.code })).toMatchObject({ ok: false, error: expect.stringContaining('Waiting') });
    ok(await svc.handle('g', { action: 'join', code: v.code, name: 'B' }));
    expect(await svc.handle('stranger', { action: 'start', code: v.code })).toMatchObject({ ok: false });
    expect(await svc.handle('g', { action: 'start', code: v.code })).toMatchObject({ ok: false, error: 'Only the host can start the game.' });
    await readyAll(v.code);
    const s = ok(await svc.handle('host', { action: 'start', code: v.code }));
    // A second Start (or a guest's, once running) changes nothing.
    expect(ok(await svc.handle('g', { action: 'start', code: v.code })).version).toBe(s.version);
    // A second Start while running changes nothing.
    expect(ok(await svc.handle('host', { action: 'start', code: v.code })).version).toBe(s.version);
    expect(s.phase).toBe('playing');
    expect(s.turnSeat).toBe(0);
    expect(s.deadline).toBe(s.serverNow + 30_000);
    expect(await svc.handle('late', { action: 'join', code: v.code, name: 'C' })).toMatchObject({ ok: false, error: expect.stringContaining('started') });
  });

  it('goes back to the room lobby and switches game with the same people', async () => {
    const { svc, readyAll } = setup();
    const v = ok(await svc.handle('h', { action: 'create', config: config('spades', ['remote', 'simple', 'remote', 'simple']), name: 'Jordan' }));
    ok(await svc.handle('g', { action: 'join', code: v.code, name: 'Bev' }));
    await readyAll(v.code);
    ok(await svc.handle('h', { action: 'start', code: v.code }));
    expect(await svc.handle('g', { action: 'switch', code: v.code, config: { game: 'morris' } })).toMatchObject({ ok: false, error: expect.stringContaining('lobby') });
    expect(await svc.handle('x', { action: 'lobby', code: v.code })).toMatchObject({ ok: false });
    const l = ok(await svc.handle('g', { action: 'lobby', code: v.code }));
    expect([l.phase, l.game, l.seat]).toEqual(['lobby', null, 2]);
    // Only the host picks the game.
    expect(await svc.handle('g', { action: 'switch', code: v.code, config: { game: 'morris' } })).toMatchObject({ ok: false, error: 'Only the host can pick the game.' });
    // Too many people for Morris? No: two people fit. Mystery needs 4, so computers fill.
    const m = ok(await svc.handle('h', { action: 'switch', code: v.code, config: { game: 'morris' } }));
    expect(m.config.game).toBe('morris');
    expect(m.config.seats).toEqual(['remote', 'remote']);
    expect(m.members.map((x) => [x.seat, x.name])).toEqual([[0, 'Jordan'], [1, 'Bev']]);
    expect(m.seat).toBe(0);
    expect(m.config.profiles.map((p) => p.name)).toEqual(['Jordan', 'Bev']);
    const c = ok(await svc.handle('h', { action: 'switch', code: v.code, config: { game: 'checkers', variant: 'modern' } }));
    expect(c.config.variant).toBe('modern');
    // People-only games need enough people.
    expect(await svc.handle('h', { action: 'switch', code: v.code, config: { game: 'imposter' } })).toMatchObject({ ok: false, error: expect.stringContaining('3 people') });
    // A late arrival joins in the lobby: a seat is added when the game allows it.
    ok(await svc.handle('h', { action: 'switch', code: v.code, config: { game: 'ultimate-ttt' } }));
    const late = ok(await svc.handle('late', { action: 'join', code: v.code, name: 'Cee' }));
    expect(late.seat).toBe(2);
    expect(late.config.seats).toEqual(['remote', 'remote', 'remote']);
    expect(new Set(late.config.profiles.map((p) => p.icon)).size).toBe(3);
    await readyAll(v.code);
    const s = ok(await svc.handle('h', { action: 'start', code: v.code }));
    expect(s.phase).toBe('playing');
    // Spades needs 4: computers fill the empty seat; a newcomer later takes a computer's place.
    ok(await svc.handle('h', { action: 'lobby', code: v.code }));
    const sp = ok(await svc.handle('h', { action: 'switch', code: v.code, config: { game: 'spades' } }));
    expect(sp.config.seats).toEqual(['remote', 'remote', 'remote', 'simple']);
    const d = ok(await svc.handle('d', { action: 'join', code: v.code, name: 'Dee' }));
    expect([d.seat, d.config.seats[3], d.config.profiles[3]!.name]).toEqual([3, 'remote', 'Dee']);
    expect(await svc.handle('e', { action: 'join', code: v.code, name: 'Eve' })).toEqual({ ok: false, error: 'This room is full.' });
  });

  it('queues Expert Spades seats from an open room and leaves room for a person to join', async () => {
    const { svc } = setup();
    const { code } = ok(await svc.handle('h', { action: 'open', name: 'Host' }));
    const prep = ok(await svc.handle('h', { action: 'switch', code, config: { game: 'spades', computerLevel: 'expert' } }));
    expect(prep.config.seats).toEqual(['remote', 'expert', 'expert', 'expert']);
    const joined = ok(await svc.handle('g', { action: 'join', code, name: 'Guest' }));
    expect(joined.config.seats).toEqual(['remote', 'remote', 'expert', 'expert']);
  });

  it('keeps a Checkers Huff and its timer in sync across a Kitchen Table room', async () => {
    const { svc, clock, readyAll } = setup();
    const { code } = ok(await svc.handle('host', { action: 'create', config: config('checkers', ['remote', 'remote'], { variant: 'kitchen' }), name: 'Host' }));
    ok(await svc.handle('guest', { action: 'join', code, name: 'Guest' }));
    await readyAll(code);
    let view = ok(await svc.handle('host', { action: 'start', code }));
    expect(view.game).toMatchObject({ variant: 'kitchen', phase: 'play' });
    const play = async (user: string, from: number, to: number) => {
      view = ok(await svc.handle(user, { action: 'move', code, version: view.version, move: { from, path: [to], captures: [] } }));
    };
    await play('host', 40, 33);
    await play('guest', 19, 26);
    await play('host', 44, 37);
    expect(view.game).toMatchObject({ huffable: [33] });
    const deadline = view.deadline;
    clock.advance(1000);
    const huff = { action: 'move', code, version: view.version, move: { kind: 'huff', square: 33 } } as const;
    expect(await svc.handle('guest', { ...huff, version: huff.version - 1 })).toEqual({ ok: false, error: 'stale' });
    const after = ok(await svc.handle('guest', huff));
    expect(after.turnSeat).toBe(1);
    expect(after.deadline).toBe(deadline);
    expect((after.game as CheckersState).board[33]).toBeNull();
    expect(ok(await svc.handle('host', { action: 'view', code })).game).toEqual(after.game);
  });

  it('waits for the Ludi piece to land before accepting the bonus roll', async () => {
    let now = 5000;
    const svc = createRoomService(memoryStore(), { now: () => now, rng: () => 0.99 });
    let view = ok(await svc.handle('h', { action: 'create', config: config('ludi', ['remote', 'remote']), name: 'Host' }));
    const { code } = view;
    ok(await svc.handle('g', { action: 'join', code, name: 'Guest' }));
    ok(await svc.handle('h', { action: 'ready', code, ready: true }));
    ok(await svc.handle('g', { action: 'ready', code, ready: true }));
    view = ok(await svc.handle('h', { action: 'start', code }));
    view = ok(await svc.handle('h', { action: 'move', code, version: view.version, move: { kind: 'roll' } }));
    view = ok(await svc.handle('h', { action: 'move', code, version: view.version, move: { kind: 'move', piece: 0 } }));
    expect(view.turnSeat).toBe(0);
    expect(view.resumeAt).toBe(now + 460);
    expect(view.deadline).toBe(view.resumeAt + 15000);
    const roll = { action: 'move', code, version: view.version, move: { kind: 'roll' } } as const;
    expect(await svc.handle('h', roll)).toMatchObject({ ok: false, error: 'Wait for the piece to land.' });
    now = view.resumeAt;
    expect(await svc.handle('h', roll)).toMatchObject({ ok: true });
  });

  it('holds an eight-seat Stash roll in place until its owner distributes the dice', async () => {
    const { svc, clock, readyAll } = setup();
    const { code } = ok(await svc.handle('h', { action: 'open', name: 'Host' }));
    for (let i = 1; i < 8; i++) ok(await svc.handle(`guest${i}`, { action: 'join', code, name: `Guest ${i}` }));
    ok(await svc.handle('h', { action: 'switch', code, config: { game: 'stash' } }));
    await readyAll(code);
    const start = ok(await svc.handle('h', { action: 'start', code }));
    expect(start.config.timerOn).toBe(false);
    const rolled = ok(await svc.handle('h', { action: 'move', code, version: start.version, move: 'roll' }));
    expect(rolled.game).toMatchObject({ cash: Array(8).fill(20), turn: 0, delivered: [false, false, false] });
    clock.advance(300000);
    expect(ok(await svc.handle('guest1', { action: 'tick', code })).version).toBe(rolled.version);
    const request = { action: 'move', code, version: rolled.version, move: { kind: 'deliver', die: 0 } } as const;
    expect(await svc.handle('guest1', request)).toMatchObject({ ok: false });
    let view = ok(await svc.handle('h', request));
    expect(await svc.handle('h', request)).toMatchObject({ ok: false, error: 'stale' });
    for (let die = 1; die < 3; die++) {
      view = ok(await svc.handle('h', { ...request, version: view.version, move: { kind: 'deliver', die } }));
    }
    const state = view.game as StashState;
    expect(state.pot + state.cash.reduce((a, b) => a + b)).toBe(160);
    expect(state.turn).toBe(0);
    const passed = ok(await svc.handle('h', { ...request, version: view.version, move: 'end-turn' }));
    expect(passed.turnSeat).toBe(1);
  });

  it('applies moves only for the seat whose turn it is, with version checks', async () => {
    const { svc, readyAll } = setup();
    const v = ok(await svc.handle('h', { action: 'create', config: config('ultimate-ttt', ['remote', 'remote']), name: 'A' }));
    ok(await svc.handle('g', { action: 'join', code: v.code, name: 'B' }));
    await readyAll(v.code);
    let s = ok(await svc.handle('h', { action: 'start', code: v.code }));
    expect(await svc.handle('g', { action: 'move', code: v.code, version: s.version, move: 0 })).toMatchObject({ ok: false, error: expect.stringContaining('not your turn') });
    expect(await svc.handle('h', { action: 'move', code: v.code, version: s.version - 1, move: 0 })).toEqual({ ok: false, error: 'stale' });
    expect(await svc.handle('h', { action: 'move', code: v.code, version: s.version, move: 9999 })).toMatchObject({ ok: false, error: expect.stringContaining('not allowed') });
    expect(await svc.handle('outsider', { action: 'move', code: v.code, version: s.version, move: 0 })).toMatchObject({ ok: false, error: expect.stringContaining('not in this room') });
    s = ok(await svc.handle('h', { action: 'move', code: v.code, version: s.version, move: 0 }));
    expect(s.turnSeat).toBe(1);
  });

  it('never sends hidden mines, traps, other hands or the deal seed to a browser', async () => {
    const { svc, store, readyAll } = setup();
    // Ultimate Tic Tac Toe mines.
    const u = ok(await svc.handle('h', { action: 'create', config: config('ultimate-ttt', ['remote', 'simple']), name: 'A' }));
    await readyAll(u.code);
    const us = ok(await svc.handle('h', { action: 'start', code: u.code }));
    const full = store.rooms.get(u.code)!.session!.game as UtttState;
    expect(full.mines.length).toBeGreaterThan(0);
    const g = us.game as UtttState;
    expect(g.mines).toEqual([]);
    expect(g.mineMap).toEqual([]);
    expect(us.lock).toMatchObject({ secret: null, map: null });
    expect(JSON.stringify(store.views.get(`${u.code}:0`))).not.toContain(full.mineMap.join(','));

    // Modern Checkers mines: each player sees only their own.
    const c = ok(await svc.handle('h', { action: 'create', config: config('checkers', ['remote', 'remote'], { variant: 'modern' }), name: 'A' }));
    ok(await svc.handle('g', { action: 'join', code: c.code, name: 'B' }));
    await readyAll(c.code);
    const cs = ok(await svc.handle('h', { action: 'start', code: c.code }));
    expect((cs.game as CheckersState).phase).toBe('plant');
    // Both plant at once: neither move is turned down as stale.
    ok(await svc.handle('g', { action: 'move', code: c.code, version: cs.version, move: { kind: 'plant', squares: [1, 3] } }));
    const both = ok(await svc.handle('h', { action: 'move', code: c.code, version: cs.version, move: { kind: 'plant', squares: [40, 42] } }));
    const ckReal = store.rooms.get(c.code)!.session!.game as CheckersState;
    expect(ckReal.mines).toEqual([[40, 42], [1, 3]]);
    const mine = both.game as CheckersState;
    expect(mine.phase).toBe('play');
    expect(mine.mines).toEqual([[40, 42], []]);
    expect(mine.planted[1]).toEqual([-1, -1]);
    expect(JSON.stringify(store.views.get(`${c.code}:1`))).not.toContain('[40,42]');

    // Spades hands and seed.
    const sp = ok(await svc.handle('h', { action: 'create', config: config('spades', ['remote', 'remote', 'simple', 'simple']), name: 'A' }));
    ok(await svc.handle('g', { action: 'join', code: sp.code, name: 'B' }));
    await readyAll(sp.code);
    ok(await svc.handle('h', { action: 'start', code: sp.code }));
    const real = store.rooms.get(sp.code)!.session!.game as SpadesState;
    for (const seat of [0, 1, 2, 3]) {
      const view = store.views.get(`${sp.code}:${seat}`)!;
      const s = view.game as SpadesState;
      expect(s.seed).toBe(0);
      expect(s.hands[seat]).toEqual(real.hands[seat]);
      for (const other of [0, 1, 2, 3].filter((o) => o !== seat)) {
        expect(s.hands[other]!.every((card) => card === HIDDEN_CARD)).toBe(true);
        expect(s.hands[other]).toHaveLength(real.hands[other]!.length);
      }
      const text = JSON.stringify(view);
      expect(text).not.toContain(String(real.seed));
      for (const other of [0, 1, 2, 3].filter((o) => o !== seat)) for (const card of real.hands[other]!) {
        if (!real.hands[seat]!.includes(card)) expect(s.hands.flat()).not.toContain(card);
      }
    }
  });

  it('reveals the mine map and secret only when the game is over', async () => {
    const { svc, clock, readyAll } = setup();
    const v = ok(await svc.handle('h', { action: 'create', config: config('ultimate-ttt', ['remote', 'challenging']), name: 'A' }));
    await readyAll(v.code);
    let s = ok(await svc.handle('h', { action: 'start', code: v.code }));
    const ttt = ONLINE_GAMES['ultimate-ttt'].rules;
    for (let n = 0; n < 400 && s.phase === 'playing'; n++) {
      clock.advance(COMPUTER_DELAY_MS);
      if (s.turnSeat === 0) {
        const move = ttt.legalMoves(s.game, 0)[0];
        s = ok(await svc.handle('h', { action: 'move', code: v.code, version: s.version, move }));
      } else s = ok(await svc.handle('h', { action: 'step', code: v.code }));
    }
    expect(s.phase).toBe('over');
    expect(s.lock?.secret).toMatch(/^[0-9a-f]{32}$/);
    expect(s.lock?.map?.length).toBe(9);
    expect((s.game as UtttState).mineMap).toEqual(s.lock!.map);
  });

  it('times out a player only after the deadline, and pauses after a Spades trick', async () => {
    const { svc, clock, readyAll } = setup();
    const v = ok(await svc.handle('h', { action: 'create', config: config('morris', ['remote', 'remote']), name: 'A' }));
    ok(await svc.handle('g', { action: 'join', code: v.code, name: 'B' }));
    await readyAll(v.code);
    const s = ok(await svc.handle('h', { action: 'start', code: v.code }));
    clock.advance(10_000);
    expect(ok(await svc.handle('g', { action: 'tick', code: v.code })).version).toBe(s.version);
    clock.advance(5_001);
    const t = ok(await svc.handle('g', { action: 'tick', code: v.code }));
    expect(t.turnSeat).toBe(1);
    expect(t.lastEvents[0]).toMatchObject({ kind: 'timeout', seat: 0 });

    // Spades: everyone remote except one computer; play until a trick ends.
    const sp = ok(await svc.handle('h', { action: 'create', config: config('spades', ['remote', 'simple', 'simple', 'simple']), name: 'A' }));
    await readyAll(sp.code);
    let x = ok(await svc.handle('h', { action: 'start', code: sp.code }));
    const rules = ONLINE_GAMES.spades.rules;
    for (let n = 0; n < 60; n++) {
      clock.advance(COMPUTER_DELAY_MS);
      if (x.turnSeat === 0) x = ok(await svc.handle('h', { action: 'move', code: sp.code, version: x.version, move: rules.legalMoves(x.game, 0)[0] }));
      else x = ok(await svc.handle('h', { action: 'step', code: sp.code }));
      if (x.lastEvents.some((e) => e.kind === 'trick')) break;
    }
    expect(x.lastEvents.some((e) => e.kind === 'trick')).toBe(true);
    expect(x.resumeAt).toBe(x.serverNow + 1500);
    if (x.turnSeat !== 0) {
      // Computer waits for the pause.
      clock.advance(COMPUTER_DELAY_MS);
      expect(ok(await svc.handle('h', { action: 'step', code: sp.code })).version).toBe(x.version);
      clock.advance(1500);
      expect(ok(await svc.handle('h', { action: 'step', code: sp.code })).version).toBe(x.version + 1);
    } else {
      expect(x.deadline).toBe(x.serverNow + 15_000 + 1500);
    }
  });

  it('plays a full game of every online game with computers through JSON storage', async () => {
    for (const game of Object.keys(ONLINE_GAMES) as OnlineGameId[]) {
      if (ONLINE_GAMES[game].humansOnly) continue;
      const { svc, clock, readyAll } = setup();
      const rules = ONLINE_GAMES[game].rules;
      const n = game === 'spades' ? 4 : game === 'imposter' ? 3 : game === 'mystery' ? 4 : game === 'gofish' ? 3 : game === 'dominoes' ? 4 : game === 'ludi' || game === 'stash' ? 3 : 2;
      const seats: RoomConfig['seats'] = ['remote', ...Array.from({ length: n - 1 }, () => 'simple' as const)];
      const v = ok(await svc.handle('h', { action: 'create', config: config(game, seats, { settings: { target: '300' } }), name: 'A' }));
      await readyAll(v.code);
      let s = ok(await svc.handle('h', { action: 'start', code: v.code }));
      for (let i = 0; i < 20000 && s.phase === 'playing'; i++) {
        clock.advance(10_000);
        if (s.turnSeat === 0) {
          const moves = rules.legalMoves(s.game, 0);
          if (!moves.length && s.deadline !== null) {
            clock.advance(Math.max(0, s.deadline - s.serverNow));
            s = ok(await svc.handle('h', { action: 'tick', code: v.code }));
          } else {
            s = ok(await svc.handle('h', { action: 'move', code: v.code, version: s.version, move: moves[moves.length - 1] }));
          }
        } else s = ok(await svc.handle('h', { action: 'step', code: v.code }));
      }
      expect(s.phase, game).toBe('over');
      expect(s.status.kind, game).not.toBe('playing');
      // Host can start a new game in the same room.
      expect(ok(await svc.handle('h', { action: 'start', code: v.code })).phase, game).toBe('playing');
    }
  }, 60_000);

  it('Go Fish: each phone sees only its own hand; the pond is card backs', async () => {
    const { svc, readyAll } = setup();
    const v = ok(await svc.handle('a', { action: 'create', config: config('gofish', ['remote', 'remote']), name: 'A' }));
    ok(await svc.handle('b', { action: 'join', code: v.code, name: 'B' }));
    await readyAll(v.code);
    ok(await svc.handle('a', { action: 'start', code: v.code }));
    const [va, vb] = await Promise.all(['a', 'b'].map(async (id) => ok(await svc.handle(id, { action: 'join', code: v.code, name: id }))));
    const ga = va!.game as GoFishState;
    const gb = vb!.game as GoFishState;
    expect(ga.hands[0]!.some((c) => c !== HIDDEN_CARD)).toBe(true);
    expect(ga.hands[1]!.every((c) => c === HIDDEN_CARD)).toBe(true);
    expect(gb.hands[0]!.every((c) => c === HIDDEN_CARD)).toBe(true);
    expect([...ga.pond, ...gb.pond].every((c) => c === HIDDEN_CARD)).toBe(true);
  });

  it('keeps the Imposter word and role on the server: each seat sees only its own secret', async () => {
    const { svc, readyAll } = setup();
    const v = ok(await svc.handle('a', { action: 'create', config: config('imposter', ['remote', 'remote', 'remote']), name: 'A' }));
    ok(await svc.handle('b', { action: 'join', code: v.code, name: 'B' }));
    ok(await svc.handle('c', { action: 'join', code: v.code, name: 'C' }));
    await readyAll(v.code);
    let s = ok(await svc.handle('a', { action: 'start', code: v.code }));
    const who = ['a', 'b', 'c'];
    const chars = ['cubist', 'splatter', 'dots'];
    for (let seat = 0; seat < 3; seat++) {
      s = ok(await svc.handle(who[seat]!, { action: 'move', code: v.code, version: s.version, move: { kind: 'pick', character: chars[seat] } }));
    }
    const views = await Promise.all(who.map(async (id) => ok(await svc.handle(id, { action: 'join', code: v.code, name: id }))));
    const games = views.map((x) => x.game as ImposterState);
    expect(games.every((g) => g.phase === 'clue' && g.plan.length === 0)).toBe(true);
    const imposters = games.filter((g) => g.mine?.imposter);
    expect(imposters).toHaveLength(1);
    expect(imposters[0]!.mine!.word).toBeNull();
    const words = new Set(games.filter((g) => !g.mine?.imposter).map((g) => g.mine!.word));
    expect(words.size).toBe(1);
    expect([...words][0]).toBeTruthy();
    // Nothing in another seat's view names the word.
    const word = [...words][0]!;
    const imposterView = JSON.stringify(views[games.indexOf(imposters[0]!)]);
    expect(imposterView.includes(word)).toBe(false);

    // A clue that gives the word away is refused for the crew.
    const crewSeat = games.findIndex((g) => !g.mine?.imposter);
    let cur = views[0]!;
    let guard = 0;
    while (cur.turnSeat !== crewSeat && guard++ < 10) {
      const seat = cur.turnSeat!;
      cur = ok(await svc.handle(who[seat]!, { action: 'move', code: v.code, version: cur.version, move: { kind: 'clue', text: 'hmm' } }));
    }
    const bad = await svc.handle(who[crewSeat]!, { action: 'move', code: v.code, version: cur.version, move: { kind: 'clue', text: `a ${word}` } });
    expect(bad.ok).toBe(false);

    // Give the rest of the clues, then check votes stay hidden from others.
    for (let i = 0; i < 20 && (cur.game as ImposterState).phase === 'clue'; i++) {
      cur = ok(await svc.handle(who[cur.turnSeat!]!, { action: 'move', code: v.code, version: cur.version, move: { kind: 'clue', text: 'hmm' } }));
    }
    const voter = cur.turnSeat!;
    const target = (voter + 1) % 3;
    cur = ok(await svc.handle(who[voter]!, { action: 'move', code: v.code, version: cur.version, move: { kind: 'vote', target } }));
    const other = (voter + 1) % 3;
    const seen = ok(await svc.handle(who[other]!, { action: 'join', code: v.code, name: 'x' })).game as ImposterState;
    expect(seen.votes[voter]).toBe(VOTE_HIDDEN);
    expect(seen.votes[other]).toBe(NOT_VOTED);
    expect((ok(await svc.handle(who[voter]!, { action: 'join', code: v.code, name: 'x' })).game as ImposterState).votes[voter]).toBe(target);
  });

  it('keeps Murder Mystery roles, unsearched evidence, other hands and planted clues on the server', async () => {
    const { svc, readyAll } = setup();
    const ids = ['a', 'b', 'c', 'd'];
    const v = ok(await svc.handle('a', { action: 'create', config: config('mystery', ['remote', 'remote', 'remote', 'remote']), name: 'A' }));
    for (const id of ids.slice(1)) ok(await svc.handle(id, { action: 'join', code: v.code, name: id }));
    await readyAll(v.code);
    let cur = ok(await svc.handle('a', { action: 'start', code: v.code }));
    // Whoever moves first searches the crime scene.
    const first = cur.turnSeat!;
    const scene = (cur.game as MysteryState).scene;
    cur = ok(await svc.handle(ids[first]!, { action: 'move', code: v.code, version: cur.version, move: { kind: 'search', place: scene } }));
    for (const [seat, id] of ids.entries()) {
      const g = ok(await svc.handle(id, { action: 'join', code: v.code, name: id })).game as MysteryState;
      expect(g.piles.every((p) => p.length === 0)).toBe(true);
      expect(g.pileSizes!.reduce((a, b) => a + b, 0)).toBeGreaterThan(10);
      expect(g.hands.every((h, i) => i === seat || h.length === 0)).toBe(true);
      expect(g.handSizes![first]).toBe(1);
      expect(g.weapon).toBe(-1);
      const visible = g.roles.filter((r) => r !== null);
      expect(visible).toHaveLength(1);
      expect(g.roles[seat]).not.toBeNull();
      expect(JSON.stringify(g).includes('"planted"')).toBe(false);
    }
  });

  it('Sketch It carries its private prompt history over rematches, lobby return and pack changes', async () => {
    const { svc, readyAll } = setup();
    const { code } = ok(await svc.handle('host', { action: 'create', name: 'Host', config: config('sketch', ['remote', 'remote'], { variant: 'everyday', timerOn: false }) }));
    ok(await svc.handle('guest', { action: 'join', code, name: 'Guest' }));
    const seen = new Set<string>();
    const ids = ['host', 'guest'];
    const inspect = async (state: SeatView) => {
      const drawer = ids[(state.game as SketchRoomState).drawer]!;
      const other = drawer === 'host' ? 'guest' : 'host';
      const drawerView = ok(await svc.handle(drawer, { action: 'view', code })).game as SketchRoomState;
      const guesserView = ok(await svc.handle(other, { action: 'view', code })).game as SketchRoomState;
      expect(drawerView.word).toBeTruthy();
      expect(drawerView).not.toHaveProperty('promptHistory');
      expect(guesserView).not.toHaveProperty('promptHistory');
      expect(guesserView).toMatchObject({ word: '', deck: [] });
      const key = promptKey(drawerView.word);
      expect(seen.has(key), drawerView.word).toBe(false);
      seen.add(key);
      return drawer;
    };
    for (let match = 0; match < 20; match++) {
      if (match === 10) {
        ok(await svc.handle('host', { action: 'lobby', code }));
        ok(await svc.handle('host', { action: 'switch', code, config: { game: 'sketch', variant: 'mix' } }));
      }
      await readyAll(code);
      let state = ok(await svc.handle('host', { action: 'start', code }));
      while (state.phase !== 'over') {
        const drawer = await inspect(state);
        const move = async (type: 'skip' | 'start' | 'giveUp' | 'next') => {
          state = ok(await svc.handle(drawer, { action: 'move', code, version: state.version, move: { type } }));
        };
        await move('skip');
        await inspect(state);
        await move('start');
        await move('giveUp');
        await move('next');
      }
    }
    expect(seen.size).toBe(480); // 20 matches × 12 rounds (two players) × a skip each round
  });

  it('Sketch It: the word stays with the drawer, guessers play at once, and strokes keep the clock', async () => {
    const { svc, clock, readyAll } = setup();
    const who = ['a', 'b', 'c'];
    expect(await svc.handle('a', { action: 'create', config: config('sketch', ['remote', 'simple']), name: 'A' })).toMatchObject({ ok: false });
    const v = ok(await svc.handle('a', { action: 'create', config: config('sketch', ['remote', 'remote', 'remote'], { variant: 'cookout' }), name: 'A' }));
    ok(await svc.handle('b', { action: 'join', code: v.code, name: 'B' }));
    ok(await svc.handle('c', { action: 'join', code: v.code, name: 'C' }));
    await readyAll(v.code);
    let s = ok(await svc.handle('a', { action: 'start', code: v.code }));
    const look = async (id: string) => ok(await svc.handle(id, { action: 'view', code: v.code }));
    const drawerSeat = (s.game as SketchRoomState).drawer;
    const drawer = who[drawerSeat]!;
    const g0 = (await look(drawer)).game as SketchRoomState;
    const word = g0.word;
    expect(word).toBeTruthy();
    expect(g0.deck).toEqual([]);
    const guessers = who.filter((_, i) => i !== drawerSeat);
    for (const id of guessers) {
      const view = await look(id);
      expect((view.game as SketchRoomState).word).toBe('');
      expect(JSON.stringify(view).toLowerCase().includes(word.toLowerCase())).toBe(false);
    }
    // A guesser cannot start the round; the drawer can.
    expect((await svc.handle(guessers[0]!, { action: 'move', code: v.code, version: s.version, move: { type: 'start' } })).ok).toBe(false);
    s = ok(await svc.handle(drawer, { action: 'move', code: v.code, version: s.version, move: { type: 'start' } }));
    const deadline = s.deadline!;
    // 60 seconds to draw after a 3-2-1 (3 × 1.2s = 3.6s).
    expect(deadline).toBe(s.serverNow + 63_600);
    clock.advance(5000);
    // Moves on an old version are fine here: several people act at once.
    s = ok(await svc.handle(drawer, { action: 'move', code: v.code, version: 0, move: { type: 'stroke', s: { id: 0, part: 0, c: '#111827', w: 0.018, p: [100, 100, 500, 500] } } }));
    expect((s.game as SketchRoomState).strokes).toHaveLength(1);
    expect(s.deadline).toBe(deadline);
    // A guesser cannot draw; bad strokes are refused.
    expect((await svc.handle(guessers[0]!, { action: 'move', code: v.code, version: 0, move: { type: 'stroke', s: { id: 1, part: 0, c: '#111827', w: 0.018, p: [1, 1] } } })).ok).toBe(false);
    expect((await svc.handle(drawer, { action: 'move', code: v.code, version: 0, move: { type: 'stroke', s: { id: 1, part: 0, c: 'red', w: 0.018, p: [1, 1] } } })).ok).toBe(false);
    // Wrong guesses show in the feed; a right one scores and is not shown.
    s = ok(await svc.handle(guessers[0]!, { action: 'move', code: v.code, version: 0, move: { type: 'guess', text: 'zzzz qqqq' } }));
    expect((s.game as SketchRoomState).feed.at(-1)).toMatchObject({ kind: 'wrong', text: 'zzzz qqqq' });
    // The first right guess ends the round: 10 + 5 quick bonus to the guesser, 5 + 5 to the drawer.
    s = ok(await svc.handle(guessers[1]!, { action: 'move', code: v.code, version: 0, move: { type: 'guess', text: word } }));
    const g = s.game as SketchRoomState;
    expect(g.feed.at(-1)).toMatchObject({ kind: 'correct', text: '' });
    expect(g.phase).toBe('roundEnd');
    expect(g.word).toBe(word);
    expect(g.scores[drawerSeat]).toBe(10);
    expect(g.scores[who.indexOf(guessers[1]!)]).toBe(15);
    // Anyone can move the game on, not just the drawer.
    s = ok(await svc.handle(guessers[0]!, { action: 'move', code: v.code, version: s.version, move: { type: 'next' } }));
    expect((s.game as SketchRoomState).phase).toBe('reveal');
    // The rest of the game runs out on timeouts.
    for (let i = 0; i < 200 && s.phase === 'playing'; i++) {
      clock.advance(64_000);
      s = ok(await svc.handle('a', { action: 'tick', code: v.code }));
    }
    expect(s.phase).toBe('over');
    expect(s.status.kind).toBe('won');
  });
});

describe('leaving a room', () => {
  it('removes the seat, passes the host on, renumbers the rest and tells everyone', async () => {
    const { svc } = setup();
    const v = ok(await svc.handle('a', { action: 'open', name: 'Ana' }));
    ok(await svc.handle('b', { action: 'join', code: v.code, name: 'Bo' }));
    ok(await svc.handle('c', { action: 'join', code: v.code, name: 'Cy' }));
    expect((await svc.handle('a', { action: 'leave', code: v.code })).ok).toBe(true);
    const b = ok(await svc.handle('b', { action: 'view', code: v.code }));
    expect(b.members.map((m) => [m.name, m.seat])).toEqual([['Bo', 0], ['Cy', 1]]);
    expect(b.host).toBe('b');
    expect(b.seat).toBe(0);
    expect(b.departed?.at(-1)?.name).toBe('Ana');
    expect(b.config.seats).toHaveLength(2);
    // Leaving twice is harmless; a leaver can come back with the code.
    expect((await svc.handle('a', { action: 'leave', code: v.code })).ok).toBe(true);
    expect((await svc.handle('a', { action: 'view', code: v.code })).ok).toBe(false);
    ok(await svc.handle('a', { action: 'join', code: v.code, name: 'Ana' }));
  });

  it('mid-game, sends everyone back to the room and keeps the game seated', async () => {
    const { svc, readyAll } = setup();
    const v = ok(await svc.handle('a', { action: 'create', config: config('ludi', ['remote', 'remote', 'remote']), name: 'A' }));
    ok(await svc.handle('b', { action: 'join', code: v.code, name: 'B' }));
    ok(await svc.handle('c', { action: 'join', code: v.code, name: 'C' }));
    await readyAll(v.code);
    ok(await svc.handle('a', { action: 'start', code: v.code }));
    ok(await svc.handle('b', { action: 'leave', code: v.code }));
    const a = ok(await svc.handle('a', { action: 'view', code: v.code }));
    expect(a.phase).toBe('lobby');
    expect(a.config.game).toBe('ludi');
    expect(a.members.map((m) => m.name)).toEqual(['A', 'C']);
    expect(a.departed?.at(-1)?.name).toBe('B');
    await readyAll(v.code);
    ok(await svc.handle('a', { action: 'start', code: v.code }));
  });

  it('a people-only game too small after someone leaves goes back to picking a game', async () => {
    const { svc } = setup();
    const v = ok(await svc.handle('a', { action: 'create', config: config('sketch', ['remote', 'remote']), name: 'A' }));
    ok(await svc.handle('b', { action: 'join', code: v.code, name: 'B' }));
    ok(await svc.handle('b', { action: 'leave', code: v.code }));
    const a = ok(await svc.handle('a', { action: 'view', code: v.code }));
    expect(a.config.game).not.toBe('sketch');
    expect(a.members).toHaveLength(1);
  });
});

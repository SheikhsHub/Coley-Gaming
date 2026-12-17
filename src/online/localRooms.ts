/**
 * Local in-browser room referee and deterministic fixture builder for offline
 * A/B review. Uses the real room service (`server/rooms.ts`) against an
 * in-memory store with fictional players only — zero live APIs, zero network,
 * zero credentials, and zero real rooms.
 */
import { createRoomService, memoryStore, type RoomRecord } from '../../server/rooms';
import { createStatsService, memoryStatsStore } from '../../server/stats';
import { seededRng } from '../engine/rng';
import type { RoomRequest, RoomResponse, SeatView, StatsResponse } from './protocol';
import { defaultProfile } from '../ui/players';
import type { DominoState } from '../games/dominoes/rules';
import { legalMoves as dominoLegalMoves } from '../games/dominoes/rules';
import { fromStroke, type SketchRoomState } from '../games/sketch/room';
import { atOf, type HiddenLinkState } from '../games/hiddenlink/rules';

export const DEMO_ROOM_CODE = 'H7K4M';

const FICTIONAL_USERS = {
  host: { id: 'demo-maya', name: 'Maya' },
  guest1: { id: 'demo-devon', name: 'Devon' },
  guest2: { id: 'demo-nadia', name: 'Nadia' },
  guest3: { id: 'demo-tariq', name: 'Tariq' },
} as const;

type Listener = (view: SeatView) => void;

const listeners = new Map<string, Set<Listener>>();
const store = memoryStore();
const statsStore = memoryStatsStore();
const statsSvc = createStatsService(statsStore, () => Date.now());
const svc = createRoomService(store, { now: () => Date.now(), rng: seededRng(42) }, statsSvc);

let activeUserId: string = FICTIONAL_USERS.host.id;
let seeded = false;

function emitViews(code: string) {
  for (const [key, set] of listeners.entries()) {
    const [c, seatStr] = key.split(':');
    if (c !== code) continue;
    const view = store.views.get(`${code}:${seatStr}`);
    if (view) {
      const copy = structuredClone(view);
      for (const fn of set) fn(copy);
    }
  }
}

async function ensureSeeded() {
  if (seeded) return;
  seeded = true;

  // Seed fictional saved stats for Player stats sheet.
  const entries: { id: string; name: string; pin: string; wins: Record<string, [number, number]> }[] = [
    { id: FICTIONAL_USERS.host.id, name: 'Maya', pin: '1234', wins: { dominoes: [4, 1], spades: [3, 2], hiddenlink: [2, 1] } },
    { id: FICTIONAL_USERS.guest1.id, name: 'Devon', pin: '2345', wins: { dominoes: [3, 2], sketch: [2, 1], spades: [2, 2] } },
    { id: FICTIONAL_USERS.guest2.id, name: 'Nadia', pin: '3456', wins: { hiddenlink: [3, 2], dominoes: [2, 2], sketch: [1, 2] } },
    { id: FICTIONAL_USERS.guest3.id, name: 'Tariq', pin: '4567', wins: { spades: [2, 3], dominoes: [2, 2], hiddenlink: [1, 2] } },
  ];
  let ver = 1;
  // PIN hashing needs Web Crypto. Keep LAN review rooms playable over plain HTTP.
  for (const e of globalThis.crypto?.subtle ? entries : []) {
    const locked = await statsSvc.lockIn(e.id, e.name, e.pin);
    for (const [game, [w, l]] of Object.entries(e.wins)) {
      for (let i = 0; i < w; i++) {
        await statsSvc.record([{ playerId: locked.playerId, game, outcome: 'win', roomCode: 'SEED1', roomVersion: ver++ }]);
      }
      for (let i = 0; i < l; i++) {
        await statsSvc.record([{ playerId: locked.playerId, game, outcome: 'loss', roomCode: 'SEED1', roomVersion: ver++ }]);
      }
    }
  }

  // Seed a joinable open waiting room with deterministic code DEMO_ROOM_CODE.
  const opened = await svc.handle(FICTIONAL_USERS.host.id, { action: 'open', name: FICTIONAL_USERS.host.name });
  if (opened.ok) {
    renameRoom(opened.view.code, DEMO_ROOM_CODE);
    await svc.handle(FICTIONAL_USERS.guest2.id, { action: 'join', code: DEMO_ROOM_CODE, name: FICTIONAL_USERS.guest2.name });
  }
}

function renameRoom(fromCode: string, toCode: string) {
  const rec = store.rooms.get(fromCode);
  if (!rec) return;
  store.rooms.delete(fromCode);
  const next: RoomRecord = { ...rec, code: toCode };
  store.rooms.set(toCode, next);
  for (const [k, v] of [...store.views.entries()]) {
    if (k.startsWith(`${fromCode}:`)) {
      store.views.delete(k);
      const seat = k.split(':')[1]!;
      store.views.set(`${toCode}:${seat}`, { ...v, code: toCode });
    }
  }
}

export function setLocalUser(userId: string) {
  activeUserId = userId;
}

export async function localRoomCall(req: Exclude<RoomRequest, { action: 'stats' }>): Promise<RoomResponse> {
  await ensureSeeded();
  const res = await svc.handle(activeUserId, req);
  if (res.ok) emitViews(res.view.code);
  return res;
}

export async function localStatsCall(): Promise<StatsResponse> {
  await ensureSeeded();
  return svc.table();
}

export async function localWatchSeat(
  code: string,
  seat: number,
  onView: (v: SeatView) => void,
  onStatus: (live: boolean) => void,
): Promise<() => void> {
  await ensureSeeded();
  const key = `${code}:${seat}`;
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(onView);
  queueMicrotask(() => onStatus(true));
  return () => {
    set?.delete(onView);
    if (set?.size === 0) listeners.delete(key);
  };
}

/**
 * Deterministic A/B fixture states for visual review and simulated walkthroughs.
 * Every state uses fixed dummy players (Maya, Devon, Nadia, Tariq) and seeded RNG.
 */
export type FixtureScreen =
  | { kind: 'home' }
  | { kind: 'create'; prefillName?: string }
  | { kind: 'join'; code: string; prefillName?: string }
  | { kind: 'room'; view: SeatView };

export async function buildFixture(name: string): Promise<FixtureScreen | null> {
  await ensureSeeded();

  if (name === 'home') {
    setLocalUser(FICTIONAL_USERS.host.id);
    return { kind: 'home' };
  }
  if (name === 'create') {
    setLocalUser(FICTIONAL_USERS.host.id);
    return { kind: 'create', prefillName: 'Maya' };
  }
  if (name === 'join') {
    setLocalUser(FICTIONAL_USERS.guest1.id);
    return { kind: 'join', code: DEMO_ROOM_CODE, prefillName: 'Devon' };
  }

  if (name === 'waiting-open' || name === 'waiting-guest' || name === 'game-picker') {
    await svc.handle(FICTIONAL_USERS.guest1.id, { action: 'join', code: DEMO_ROOM_CODE, name: FICTIONAL_USERS.guest1.name });
    const viewer = name === 'waiting-guest' ? FICTIONAL_USERS.guest1.id : FICTIONAL_USERS.host.id;
    setLocalUser(viewer);
    const r = await svc.handle(viewer, { action: 'view', code: DEMO_ROOM_CODE });
    return r.ok ? { kind: 'room', view: r.view } : null;
  }

  if (name === 'waiting-queued') {
    const r0 = await svc.handle(FICTIONAL_USERS.host.id, { action: 'open', name: 'Maya' });
    if (!r0.ok) return null;
    renameRoom(r0.view.code, 'Q8R3N');
    await svc.handle(FICTIONAL_USERS.guest1.id, { action: 'join', code: 'Q8R3N', name: 'Devon' });
    await svc.handle(FICTIONAL_USERS.guest2.id, { action: 'join', code: 'Q8R3N', name: 'Nadia' });
    const sw = await svc.handle(FICTIONAL_USERS.host.id, {
      action: 'switch',
      code: 'Q8R3N',
      config: { game: 'dominoes', settings: { partners: 'off' } },
    });
    setLocalUser(FICTIONAL_USERS.host.id);
    return sw.ok ? { kind: 'room', view: sw.view } : null;
  }

  if (name === 'sketch-draw' || name === 'sketch-hidden' || name === 'sketch-guess') {
    const profiles = [
      { ...defaultProfile(0), name: 'Maya' },
      { ...defaultProfile(1), name: 'Devon' },
      { ...defaultProfile(2), name: 'Nadia' },
    ];
    const r0 = await svc.handle(FICTIONAL_USERS.host.id, {
      action: 'create',
      name: 'Maya',
      config: { game: 'sketch', seats: ['remote', 'remote', 'remote'], profiles, timerOn: true, variant: 'everyday' },
    });
    if (!r0.ok) return null;
    const code = 'SK49P';
    renameRoom(r0.view.code, code);
    await svc.handle(FICTIONAL_USERS.guest1.id, { action: 'join', code, name: 'Devon' });
    await svc.handle(FICTIONAL_USERS.guest2.id, { action: 'join', code, name: 'Nadia' });
    for (const u of [FICTIONAL_USERS.host.id, FICTIONAL_USERS.guest1.id, FICTIONAL_USERS.guest2.id]) {
      await svc.handle(u, { action: 'ready', code, ready: true });
    }
    const st = await svc.handle(FICTIONAL_USERS.host.id, { action: 'start', code });
    if (!st.ok) return null;
    // Keep the fictional drawing and answer stable when the real prompt bank changes.
    const fixtureRoom = store.rooms.get(code);
    if (!fixtureRoom?.session) return null;
    const fixtureGame = fixtureRoom.session.game as SketchRoomState;
    store.rooms.set(code, {
      ...fixtureRoom,
      session: {
        ...fixtureRoom.session,
        game: {
          ...fixtureGame,
          word: 'magnet',
          deck: fixtureGame.deck.filter((word) => word !== 'magnet'),
          promptHistory: ['magnet'],
        } satisfies SketchRoomState,
      },
    });

    // Start drawing phase so canvas, hideable prompt, and tools are live.
    const started = await svc.handle(FICTIONAL_USERS.host.id, {
      action: 'move',
      code,
      version: st.view.version,
      move: { type: 'start' },
    });
    if (!started.ok) return null;
    // Add crisp recognizable sample strokes (a horseshoe magnet matching the seeded prompt) and sample guesses.
    const rawStrokes = [
      // Red U-shaped magnet body
      {
        colour: '#dc2626',
        width: 0.04,
        points: [
          { x: 0.34, y: 0.32 },
          { x: 0.34, y: 0.62 },
          { x: 0.38, y: 0.74 },
          { x: 0.5, y: 0.8 },
          { x: 0.62, y: 0.74 },
          { x: 0.66, y: 0.62 },
          { x: 0.66, y: 0.32 },
        ],
      },
      // Dark steel tips on both poles
      {
        colour: '#111827',
        width: 0.04,
        points: [
          { x: 0.34, y: 0.25 },
          { x: 0.34, y: 0.34 },
        ],
      },
      {
        colour: '#111827',
        width: 0.04,
        points: [
          { x: 0.66, y: 0.25 },
          { x: 0.66, y: 0.34 },
        ],
      },
      // Magnetic field arcs above poles
      {
        colour: '#2563eb',
        width: 0.018,
        points: [
          { x: 0.25, y: 0.16 },
          { x: 0.3, y: 0.21 },
        ],
      },
      {
        colour: '#2563eb',
        width: 0.018,
        points: [
          { x: 0.75, y: 0.16 },
          { x: 0.7, y: 0.21 },
        ],
      },
      {
        colour: '#f59e0b',
        width: 0.018,
        points: [
          { x: 0.45, y: 0.18 },
          { x: 0.5, y: 0.14 },
          { x: 0.55, y: 0.18 },
        ],
      },
    ];
    let cur = started.view;
    let sid = 1;
    for (const st of rawStrokes) {
      for (const part of fromStroke(st, sid++)) {
        const m = await svc.handle(FICTIONAL_USERS.host.id, { action: 'move', code, version: cur.version, move: { type: 'stroke', s: part } });
        if (m.ok) cur = m.view;
      }
    }
    if (name !== 'sketch-guess') {
      const g1 = await svc.handle(FICTIONAL_USERS.guest1.id, { action: 'move', code, version: cur.version, move: { type: 'guess', text: 'horse' } });
      if (g1.ok) cur = g1.view;
    }
    const g2 = await svc.handle(FICTIONAL_USERS.guest2.id, { action: 'move', code, version: cur.version, move: { type: 'guess', text: 'compass' } });
    if (g2.ok) cur = g2.view;
    const viewer = name === 'sketch-guess' ? FICTIONAL_USERS.guest1.id : FICTIONAL_USERS.host.id;
    setLocalUser(viewer);
    const view = await svc.handle(viewer, { action: 'view', code });
    if (!view.ok) return null;
    return { kind: 'room', view: view.view };
  }

  if (name === 'dominoes' || name === 'dominoes-first') {
    const profiles = [
      { ...defaultProfile(0), name: 'Maya' },
      { ...defaultProfile(1), name: 'Devon' },
      { ...defaultProfile(2), name: 'Nadia' },
      { ...defaultProfile(3), name: 'Tariq' },
    ];
    const r0 = await svc.handle(FICTIONAL_USERS.host.id, {
      action: 'create',
      name: 'Maya',
      config: { game: 'dominoes', seats: ['remote', 'remote', 'remote', 'remote'], profiles, timerOn: true, settings: { partners: 'off' } },
    });
    if (!r0.ok) return null;
    const code = name === 'dominoes' ? 'DM72W' : 'DM73A';
    renameRoom(r0.view.code, code);
    await svc.handle(FICTIONAL_USERS.guest1.id, { action: 'join', code, name: 'Devon' });
    await svc.handle(FICTIONAL_USERS.guest2.id, { action: 'join', code, name: 'Nadia' });
    await svc.handle(FICTIONAL_USERS.guest3.id, { action: 'join', code, name: 'Tariq' });
    for (const u of [FICTIONAL_USERS.host.id, FICTIONAL_USERS.guest1.id, FICTIONAL_USERS.guest2.id, FICTIONAL_USERS.guest3.id]) {
      await svc.handle(u, { action: 'ready', code, ready: true });
    }
    const st = await svc.handle(FICTIONAL_USERS.host.id, { action: 'start', code });
    if (!st.ok) return null;
    const userBySeat = [FICTIONAL_USERS.host.id, FICTIONAL_USERS.guest1.id, FICTIONAL_USERS.guest2.id, FICTIONAL_USERS.guest3.id];

    const targetPlays = name === 'dominoes-first' ? 1 : 9;
    let cur = st.view;
    for (let step = 0; step < targetPlays; step++) {
      const turnSeat = cur.turnSeat;
      if (turnSeat === null) break;
      const actor = userBySeat[turnSeat]!;
      const actorView = await svc.handle(actor, { action: 'view', code });
      if (!actorView.ok) break;
      const ds = actorView.view.game as DominoState;
      const legal = dominoLegalMoves(ds, turnSeat);
      if (!legal.length) break;
      // Alternate left/right plays so the chain winds nicely across the blue felt.
      const preferred = legal.find((m) => m.end === (step % 2 === 0 ? 'R' : 'L')) ?? legal[0]!;
      const res = await svc.handle(actor, { action: 'move', code, version: actorView.view.version, move: preferred });
      if (res.ok) cur = res.view;
    }

    // View from whoever has the current turn so "Your turn", legal fit dots, and private hand are active!
    const activeSeat = cur.turnSeat ?? 0;
    const activeUser = userBySeat[activeSeat]!;
    setLocalUser(activeUser);
    const finalView = await svc.handle(activeUser, { action: 'view', code });
    return finalView.ok ? { kind: 'room', view: finalView.view } : null;
  }

  if (name === 'hiddenlink' || name === 'hiddenlink-progress') {
    const profiles = [
      { ...defaultProfile(0), name: 'Maya' },
      { ...defaultProfile(1), name: 'Devon' },
      { ...defaultProfile(2), name: 'Nadia' },
    ];
    const r0 = await svc.handle(FICTIONAL_USERS.host.id, {
      action: 'create',
      name: 'Maya',
      config: { game: 'hiddenlink', seats: ['remote', 'remote', 'remote'], profiles, timerOn: true, settings: { puzzles: '4' } },
    });
    if (!r0.ok) return null;
    const code = name === 'hiddenlink' ? 'HK38C' : 'HK39D';
    renameRoom(r0.view.code, code);
    await svc.handle(FICTIONAL_USERS.guest1.id, { action: 'join', code, name: 'Devon' });
    await svc.handle(FICTIONAL_USERS.guest2.id, { action: 'join', code, name: 'Nadia' });
    for (const u of [FICTIONAL_USERS.host.id, FICTIONAL_USERS.guest1.id, FICTIONAL_USERS.guest2.id]) {
      await svc.handle(u, { action: 'ready', code, ready: true });
    }
    const st = await svc.handle(FICTIONAL_USERS.host.id, { action: 'start', code });
    if (!st.ok) return null;
    let cur = st.view;
    if (name === 'hiddenlink-progress') {
      const hs = cur.game as HiddenLinkState;
      // Solve group 0 (tiles 0, 1, 2) by Maya so 1 of 4 solved banner + 9 remaining tiles render cleanly.
      const m = await svc.handle(FICTIONAL_USERS.host.id, {
        action: 'move',
        code,
        version: cur.version,
        move: { kind: 'group', tiles: [0, 1, 2], at: atOf(hs) },
      });
      if (m.ok) cur = m.view;
    }
    setLocalUser(FICTIONAL_USERS.host.id);
    const view = await svc.handle(FICTIONAL_USERS.host.id, { action: 'view', code });
    return view.ok ? { kind: 'room', view: view.view } : null;
  }

  if (name === 'rematch') {
    const profiles = [
      { ...defaultProfile(0), name: 'Maya' },
      { ...defaultProfile(1), name: 'Devon' },
    ];
    const r0 = await svc.handle(FICTIONAL_USERS.host.id, {
      action: 'create',
      name: 'Maya',
      config: { game: 'ttt', seats: ['remote', 'remote'], profiles, timerOn: false, variant: 'classic' },
    });
    if (!r0.ok) return null;
    const code = 'RM55K';
    renameRoom(r0.view.code, code);
    await svc.handle(FICTIONAL_USERS.guest1.id, { action: 'join', code, name: 'Devon' });
    for (const u of [FICTIONAL_USERS.host.id, FICTIONAL_USERS.guest1.id]) {
      await svc.handle(u, { action: 'ready', code, ready: true });
    }
    const st = await svc.handle(FICTIONAL_USERS.host.id, { action: 'start', code });
    if (!st.ok) return null;
    const users = [FICTIONAL_USERS.host.id, FICTIONAL_USERS.guest1.id];
    const moves = [0, 3, 1, 4, 2]; // Opening player wins top row 0-1-2 in 5 quick moves.
    let cur = st.view;
    for (const cell of moves) {
      if (cur.phase !== 'playing' || cur.turnSeat === null) break;
      const u = users[cur.turnSeat]!;
      const res = await svc.handle(u, { action: 'move', code, version: cur.version, move: cell });
      if (res.ok) cur = res.view;
    }
    setLocalUser(FICTIONAL_USERS.host.id);
    const view = await svc.handle(FICTIONAL_USERS.host.id, { action: 'view', code });
    return view.ok ? { kind: 'room', view: view.view } : null;
  }

  return null;
}

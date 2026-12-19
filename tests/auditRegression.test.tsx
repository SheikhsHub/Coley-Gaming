// @vitest-environment jsdom
/** Regression tests for the five defects in the Senior Auditor's report (PR #1 audit, 19 Dec 2026). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import { defaultProfile } from '../src/ui/players';
import type { RoomConfig, RoomResponse } from '../src/online/protocol';
import { carryOver, createState, type ChessState } from '../src/games/chess/rules';
import { INKS, canvasPixels, canvasPoint, containedRect, shapeOutline } from '../src/games/sketch/Canvas';
import { LEGACY_INK_IDS, sketchRoomRules } from '../src/games/sketch/room';
import type { GameEvent } from '../src/engine/types';

// ---- shared helpers -------------------------------------------------------
const ok = (r: RoomResponse) => { if (!r.ok) throw new Error(r.error); return r.view; };

async function chessRoom(t: { now: number }) {
  const svc = createRoomService(memoryStore(), { now: () => t.now, rng: seededRng(5) });
  const config: RoomConfig = { game: 'chess', seats: ['remote', 'remote'], profiles: [defaultProfile(0), defaultProfile(1)], timerOn: true, settings: { minutes: '12' } };
  const code = ok(await svc.handle('host', { action: 'create', config, name: 'Host' })).code;
  ok(await svc.handle('guest', { action: 'join', code, name: 'Guest' }));
  ok(await svc.handle('host', { action: 'ready', code, ready: true }));
  ok(await svc.handle('guest', { action: 'ready', code, ready: true }));
  return { svc, code };
}

// ---- 1. Chess clock restore after a colour change --------------------------
describe('defect 1: a colour change after resume keeps the restored time', () => {
  it('keeps the deadline pushed out by the pause when a colour is picked after resume', async () => {
    const t = { now: 1_000_000 };
    const { svc, code } = await chessRoom(t);
    const started = ok(await svc.handle('host', { action: 'start', code }));
    const original = started.deadline!;
    t.now += 5_000;
    ok(await svc.handle('host', { action: 'pause', code }));
    t.now += 60_000;
    const resumed = ok(await svc.handle('host', { action: 'resume', code }));
    // The 60 seconds spent paused are given back.
    expect(resumed.deadline).toBe(original + 60_000);
    const picked = ok(await svc.handle('guest', { action: 'move', code, version: resumed.version, move: { kind: 'colour', id: 'jade' } }));
    expect((picked.game as ChessState).colours[1]).toBe('jade');
    expect(picked.deadline).toBe(original + 60_000);
  });
});

describe('defect 1b: a move and a clock tap after a pause charge only active play', () => {
  it('works for both seats picking colour, then move + tap', async () => {
    const t = { now: 1_000_000 };
    const { svc, code } = await chessRoom(t);
    const started = ok(await svc.handle('host', { action: 'start', code }));
    const original = started.deadline!;
    t.now += 2_000;
    ok(await svc.handle('guest', { action: 'pause', code }));
    t.now += 30_000;
    let v = ok(await svc.handle('guest', { action: 'resume', code }));
    expect(v.deadline).toBe(original + 30_000);
    v = ok(await svc.handle('host', { action: 'move', code, version: v.version, move: { kind: 'colour', id: 'gold' } }));
    expect(v.deadline).toBe(original + 30_000);
    v = ok(await svc.handle('guest', { action: 'move', code, version: v.version, move: { kind: 'colour', id: 'plum' } }));
    expect(v.deadline).toBe(original + 30_000);
    // Host plays 3 s after the resume, then taps: only 3 s of the white clock is spent.
    t.now += 3_000;
    v = ok(await svc.handle('host', { action: 'move', code, version: v.version, move: { kind: 'move', from: 'e2', to: 'e4' } }));
    t.now += 1_000;
    v = ok(await svc.handle('host', { action: 'move', code, version: v.version, move: { kind: 'tap' } }));
    // 2 s before the pause + 3 s + 1 s after the resume = 6 s of active play out of a 12 minute bank.
    expect((v.game as ChessState).balances[0]).toBe(720_000 - 6_000);
  });
});

// ---- 2. Legacy yellow stroke ----------------------------------------------
describe('defect 2: strokes in the legacy yellow from older iOS builds', () => {
  const rules = sketchRoomRules;
  const stroke = (c: string) => ({ id: 1, part: 0, c, w: 0.018, p: [100, 100, 200, 200] });
  function drawerMove(c: string) {
    const s0 = rules.setup(2, { pack: 'mix' }, seededRng(3));
    const s = rules.applyMove(s0, s0.drawer, { type: 'start' }, seededRng(1), { now: 0 }).state; // phase: drawing
    return () => rules.applyMove(s, s.drawer, { type: 'stroke', s: stroke(c) }, seededRng(1), { now: 0 });
  }
  it('accepts the current and the legacy yellow, and still refuses unknown colours', () => {
    expect(INKS.some((i) => i.id === '#facc15')).toBe(true);
    expect(LEGACY_INK_IDS).toContain('#f59e0b');
    expect(drawerMove('#facc15')().state.strokes).toHaveLength(1);
    expect(drawerMove('#f59e0b')().state.strokes).toHaveLength(1);
    expect(() => drawerMove('#123456')()).toThrow();
  });
});

// ---- 3. Rematch first move goes to the recorded winner ---------------------
describe('defect 3: rematch after a forfeit', () => {
  it('carries the session winner forward even when the chess state never recorded a result', () => {
    const s = createState(2, {}, seededRng(1), 0); // white = seat 0, result still "playing"
    expect(carryOver(s).winner).toBeNull();
    expect(carryOver(s, { kind: 'won', winners: [1] }).winner).toBe(1);
    expect(carryOver(s, { kind: 'playing' }).winner).toBeNull();
  });
  it.each([['host', 'guest', 1], ['guest', 'host', 0]] as const)('%s forfeits by pause expiry: %s moves first in the rematch', async (forfeiter, winner, winnerSeat) => {
    const t = { now: 1_000_000 };
    const { svc, code } = await chessRoom(t);
    ok(await svc.handle('host', { action: 'start', code }));
    ok(await svc.handle(forfeiter, { action: 'pause', code }));
    t.now += 4 * 60_000;
    const over = ok(await svc.handle(winner, { action: 'tick', code }));
    expect(over.status).toEqual({ kind: 'won', winners: [winnerSeat] });
    const again = ok(await svc.handle('host', { action: 'start', code }));
    expect((again.game as ChessState).white).toBe(winnerSeat);
    expect(again.turnSeat).toBe(winnerSeat);
  });
  it('a draw keeps the alternating-first rule', () => {
    const s = createState(2, {}, seededRng(1), 0);
    expect(carryOver({ ...s, result: { kind: 'draw' } }, { kind: 'draw' }).winner).toBeNull();
  });
});

// ---- 4. Promotion banner dismissal ----------------------------------------
let current: unknown;
vi.mock('../src/online/useGame', () => ({ useGame: () => current }));

describe('defect 4: the promotion banner always goes away', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('is dismissed after its second even when a clock tap arrives mid-banner', async () => {
    const { ChessScreen } = await import('../src/games/chess/ChessScreen');
    const game = createState(2, {}, seededRng(1), 0);
    const session = (events: GameEvent[]) => ({ game, status: { kind: 'playing' as const }, lastEvents: events, seats: [], timer: {} });
    const set = (events: GameEvent[]) => { current = { session: session(events), remaining: null, humanMove: vi.fn(), restart: vi.fn() }; };
    const props = { profiles: [defaultProfile(0), defaultProfile(1)], seats: [{ kind: 'human' as const }, { kind: 'human' as const }], timerOn: false, turnSeconds: 30, mode: 'race' as const, minutes: 12, onExit: () => {} };
    set([]);
    const view = render(<ChessScreen {...props} />);
    expect(view.container.querySelector('.cl-promotion')).toBeNull();
    set([{ kind: 'promotion', seat: 0, piece: 'q' }]);
    view.rerender(<ChessScreen {...props} />);
    expect(view.container.querySelector('.cl-promotion')).not.toBeNull();
    // A quick clock tap: new events arrive 300 ms later.
    await act(async () => { vi.advanceTimersByTime(300); });
    set([{ kind: 'tap', seat: 0 }]);
    view.rerender(<ChessScreen {...props} />);
    expect(view.container.querySelector('.cl-promotion')).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(view.container.querySelector('.cl-promotion')).toBeNull();
  });
  it('re-audit: a room update repeating the same promotion does not restart the dismissal timer', async () => {
    const { ChessScreen } = await import('../src/games/chess/ChessScreen');
    const game = { ...createState(2, {}, seededRng(1), 0), moves: 7, san: 'e8=Q' };
    const promo = (): GameEvent[] => [{ kind: 'promotion', seat: 0, piece: 'q' }];
    const set = (events: GameEvent[]) => { current = { session: { game, status: { kind: 'playing' as const }, lastEvents: events, seats: [], timer: {} }, remaining: null, humanMove: vi.fn(), restart: vi.fn() }; };
    const props = { profiles: [defaultProfile(0), defaultProfile(1)], seats: [{ kind: 'human' as const }, { kind: 'human' as const }], timerOn: false, turnSeconds: 30, mode: 'race' as const, minutes: 12, onExit: () => {} };
    set([]);
    const view = render(<ChessScreen {...props} />);
    set(promo());
    view.rerender(<ChessScreen {...props} />);
    expect(view.container.querySelector('.cl-promotion')).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(600); });
    // Pause / resume updates arrive carrying the same promotion again, as fresh arrays.
    set(promo());
    view.rerender(<ChessScreen {...props} />);
    set(promo());
    view.rerender(<ChessScreen {...props} />);
    await act(async () => { vi.advanceTimersByTime(450); });
    // 1050 ms after the first banner: gone, not extended to 1600 ms.
    expect(view.container.querySelector('.cl-promotion')).toBeNull();
  });
});

// ---- 5. Canvas fit ---------------------------------------------------------
describe('defect 5: canvas keeps squares square', () => {
  it('keeps a 4:3 backing store whatever box CSS gives the canvas (height-capped guesser view)', () => {
    expect(canvasPixels(292, 217, 2)).toEqual({ width: 579, height: 434 });
    // A wide, short box (max-height cap): letterboxed to 4:3, never stretched.
    const px = canvasPixels(400, 150, 1);
    expect(px.width / px.height).toBeCloseTo(4 / 3, 2);
    expect(px.height).toBeLessThanOrEqual(150);
  });
  it('maps pointers over the contained drawing, so its edges reach 0 and 1', () => {
    const box = { left: 10, top: 20, width: 400, height: 150 };
    const r = containedRect(400, 150);
    expect(r.x).toBeCloseTo(100, 6);
    expect(canvasPoint(10 + 4 + r.x, 20 + 4 + r.y, box, { left: 4, top: 4 })).toEqual({ x: 0, y: 0 });
    const end = canvasPoint(10 + 4 + r.x + r.width, 20 + 4 + r.y + r.height, box, { left: 4, top: 4 });
    expect(end.x).toBeCloseTo(1, 6);
    expect(end.y).toBeCloseTo(1, 6);
    expect(canvasPoint(0, 0, box, { left: 4, top: 4 })).toEqual({ x: 0, y: 0 });
    // The very last pixel row maps to y = 1 and a touch below the board stays at 1 (the bottom edge is live).
    expect(canvasPoint(10 + 4 + r.x + r.width / 2, 20 + 4 + r.y + r.height - 0.01, box, { left: 4, top: 4 }).y).toBeGreaterThan(0.999);
    expect(canvasPoint(10 + 4 + r.x, 20 + 4 + r.y + r.height + 30, box, { left: 4, top: 4 }).y).toBe(1);
  });
  it('keeps equal pixel sides in all four drag directions, at every edge and a corner', () => {
    const aspect = 4 / 3;
    const anchors = [{ x: 0.9, y: 0.3 }, { x: 0.1, y: 0.3 }, { x: 0.5, y: 0.95 }, { x: 0.5, y: 0.05 }, { x: 0.98, y: 0.97 }, { x: 0.02, y: 0.03 }];
    const targets = [{ x: 1, y: 0.8 }, { x: 0, y: 0.1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 0.3, y: 0.6 }, { x: 0.7, y: 0.2 }];
    for (const a of anchors) for (const b of targets) {
      if (a.x === b.x || a.y === b.y) continue;
      for (const shape of ['square', 'circle'] as const) {
        const pts = shapeOutline(a, b, shape, aspect);
        const xs = pts.map((p) => p.x * aspect), ys = pts.map((p) => p.y);
        const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
        expect(w, `${shape} ${JSON.stringify(a)}->${JSON.stringify(b)}`).toBeCloseTo(h, 6);
        for (const p of pts) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(1); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(1); }
      }
    }
  });
  it('re-audit: dragging along the exact right, bottom, left or top edge still makes a real shape', () => {
    const aspect = 4 / 3;
    const drags = [
      [{ x: 1, y: 0.2 }, { x: 1, y: 0.7 }], [{ x: 0.2, y: 1 }, { x: 0.7, y: 1 }],
      [{ x: 0, y: 0.2 }, { x: 0, y: 0.7 }], [{ x: 0.2, y: 0 }, { x: 0.7, y: 0 }],
      [{ x: 1, y: 1 }, { x: 1, y: 0.4 }], [{ x: 1, y: 1 }, { x: 0.4, y: 1 }],
    ] as const;
    for (const [a, b] of drags) for (const shape of ['square', 'circle'] as const) {
      const pts = shapeOutline(a, b, shape, aspect);
      const xs = pts.map((p) => p.x * aspect), ys = pts.map((p) => p.y);
      const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      expect(h, `${shape} ${JSON.stringify(a)}->${JSON.stringify(b)}`).toBeGreaterThan(0.1);
      expect(w).toBeCloseTo(h, 6);
      for (const p of pts) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(1); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(1); }
    }
  });
  it('the audit’s drag (0.90,0.30)->(1.00,0.80) is no longer squashed', () => {
    const pts = shapeOutline({ x: 0.9, y: 0.3 }, { x: 1, y: 0.8 }, 'square', 4 / 3);
    const w = (Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x))) * (4 / 3);
    expect(w).toBeCloseTo(Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)), 6);
  });
});

// ---- Re-audit 3 -------------------------------------------------------------
import { isNewEvents } from '../src/online/useOnlineGame';

describe('re-audit 3a: an action after the clock has expired cannot reverse the clock result', () => {
  it('a pause taken after white’s flag fell does not start a pause that later flips the winner', async () => {
    const t = { now: 1_000_000 };
    const { svc, code } = await chessRoom(t);
    const started = ok(await svc.handle('host', { action: 'start', code }));
    t.now = started.deadline! + 1_000; // white (seat 0) is out of time, nobody has ticked yet
    const after = ok(await svc.handle('guest', { action: 'pause', code }));
    expect(after.phase).toBe('over');
    expect(after.paused).toBeNull();
    expect(after.status).toEqual({ kind: 'won', winners: [1] });
    t.now += 4 * 60_000; // longer than the whole pause bank
    const later = ok(await svc.handle('host', { action: 'tick', code }));
    expect(later.status).toEqual({ kind: 'won', winners: [1] });
    expect(later.forfeitedSeat ?? null).toBeNull();
  });
  it('the same holds when the player whose clock ran out is the one who pauses', async () => {
    const t = { now: 1_000_000 };
    const { svc, code } = await chessRoom(t);
    const started = ok(await svc.handle('host', { action: 'start', code }));
    t.now = started.deadline! + 1_000;
    const after = ok(await svc.handle('host', { action: 'pause', code }));
    expect(after.paused).toBeNull();
    expect(after.status).toEqual({ kind: 'won', winners: [1] });
  });
  it('sweep: a late move in another timed game becomes the timeout, not an accepted move', async () => {
    const t = { now: 1_000_000 };
    const svc = createRoomService(memoryStore(), { now: () => t.now, rng: seededRng(9) });
    const config: RoomConfig = { game: 'four', seats: ['remote', 'remote'], profiles: [defaultProfile(0), defaultProfile(1)], timerOn: true };
    const code = ok(await svc.handle('host', { action: 'create', config, name: 'Host' })).code;
    ok(await svc.handle('guest', { action: 'join', code, name: 'Guest' }));
    ok(await svc.handle('host', { action: 'ready', code, ready: true }));
    ok(await svc.handle('guest', { action: 'ready', code, ready: true }));
    const started = ok(await svc.handle('host', { action: 'start', code }));
    const mover = started.turnSeat === 0 ? 'host' : 'guest';
    t.now = started.deadline! + 500;
    const v = ok(await svc.handle(mover, { action: 'move', code, version: started.version, move: 3 }));
    expect(v.lastEvents.some((e) => e.kind === 'timeout')).toBe(true);
    expect(v.turnSeat).not.toBe(started.turnSeat);
  });
});

describe('re-audit 3b: a repeated event does not replay its sound', () => {
  it('pause and resume bump the version but not eventSeq', async () => {
    const t = { now: 1_000_000 };
    const svc = createRoomService(memoryStore(), { now: () => t.now, rng: seededRng(11) });
    const config: RoomConfig = { game: 'four', seats: ['remote', 'remote'], profiles: [defaultProfile(0), defaultProfile(1)], timerOn: true };
    const code = ok(await svc.handle('host', { action: 'create', config, name: 'Host' })).code;
    ok(await svc.handle('guest', { action: 'join', code, name: 'Guest' }));
    ok(await svc.handle('host', { action: 'ready', code, ready: true }));
    ok(await svc.handle('guest', { action: 'ready', code, ready: true }));
    const started = ok(await svc.handle('host', { action: 'start', code }));
    const mover = started.turnSeat === 0 ? 'host' : 'guest';
    const moved = ok(await svc.handle(mover, { action: 'move', code, version: started.version, move: 3 }));
    expect(moved.eventSeq).toBeGreaterThan(started.eventSeq!);
    t.now += 1000;
    const paused = ok(await svc.handle('host', { action: 'pause', code }));
    t.now += 1000;
    const resumed = ok(await svc.handle('host', { action: 'resume', code }));
    expect(paused.version).toBeGreaterThan(moved.version);
    expect(resumed.version).toBeGreaterThan(paused.version);
    expect(paused.eventSeq).toBe(moved.eventSeq);
    expect(resumed.eventSeq).toBe(moved.eventSeq);
    expect(resumed.lastEvents).toEqual(moved.lastEvents);
  });
  it('the client plays events once per eventSeq, and falls back to the version for older servers', () => {
    const heard = { version: 5, seq: 3 };
    expect(isNewEvents(heard, { version: 6, eventSeq: 3 })).toBe(false); // pause
    expect(isNewEvents(heard, { version: 7, eventSeq: 3 })).toBe(false); // resume
    expect(isNewEvents(heard, { version: 8, eventSeq: 4 })).toBe(true); // a real new event
    expect(isNewEvents(heard, { version: 5, eventSeq: 9 })).toBe(false); // stale view
    expect(isNewEvents({ version: 5 }, { version: 6 })).toBe(true); // old server
  });
});

// ---- Re-audit 4 (post-merge): a queued computer move after the deadline -----------------
describe('re-audit 4: Low Battery computer move queued past its deadline', () => {
  async function lbRoom(seats: RoomConfig['seats']) {
    const t = { now: 7_000_000 };
    const store = memoryStore();
    const svc = createRoomService(store, { now: () => t.now, rng: seededRng(4) });
    const config: RoomConfig = { game: 'lowbattery', seats, profiles: seats.map((_, i) => defaultProfile(i)), timerOn: true, settings: { level: 'medium' } };
    const v = ok(await svc.handle('host', { action: 'create', config, name: 'Host' }));
    ok(await svc.handle('host', { action: 'ready', code: v.code, ready: true }));
    ok(await svc.handle('host', { action: 'start', code: v.code }));
    return { t, svc, store, code: v.code };
  }
  it('step applies the timeout (drains a bar) instead of playing the computer’s letter and keeping the bar', async () => {
    const r = await lbRoom(['remote', 'simple']);
    const view = async () => ok(await r.svc.handle('host', { action: 'view', code: r.code }));
    // Run the intro (ready) phase, then find a computer turn in the play phase.
    let v = await view();
    for (let i = 0; i < 12; i++) {
      const g = (r.store.rooms.get(r.code)!.session!.game as any).g;
      if (g.phase === 'play' && v.turnSeat === 1) break;
      r.t.now = Math.max(r.t.now, v.deadline ?? 0, v.resumeAt) + 1;
      v = ok(await r.svc.handle('host', { action: 'tick', code: r.code }));
    }
    const before = (r.store.rooms.get(r.code)!.session!.game as any).g;
    expect(before.phase).toBe('play');
    expect(v.turnSeat).toBe(1); // a computer seat is on the clock
    // The queued step arrives after the deadline, with no tick in between.
    r.t.now = v.deadline! + 5_000;
    ok(await r.svc.handle('host', { action: 'step', code: r.code }));
    const after = (r.store.rooms.get(r.code)!.session!.game as any).g;
    // Timeout: the bar drained and no letter was called by the late computer move.
    expect(after.called.length).toBe(before.called.length);
    expect(after.bars).toBeLessThan(before.bars);
  });
});

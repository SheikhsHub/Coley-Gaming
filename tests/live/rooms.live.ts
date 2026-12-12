/** Live end-to-end test against the deployed site and real Supabase. Run with vitest.live.config.ts. */
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { ONLINE_GAMES } from '../../src/online/registry';
import type { OnlineGameId, RoomConfig, RoomRequest, SeatView } from '../../src/online/protocol';
import { defaultProfile } from '../../src/ui/players';

const SITE = 'https://coley-gaming.vercel.app';
const URL = 'https://axvmwkdkklmcpnoqxeqn.supabase.co';
const KEY = 'sb_publishable_Acgq-JYUcztqXzObLBTAKQ_FUf5M4kI';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function player() {
  const db = createClient(URL, KEY, { auth: { persistSession: false } });
  const { data, error } = await db.auth.signInAnonymously();
  if (error || !data.session) throw error ?? new Error('no session');
  const token = data.session.access_token;
  db.realtime.setAuth(token);
  const call = async (req: RoomRequest) => {
    const r = await fetch(`${SITE}/api/room`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(req) });
    return (await r.json()) as { ok: true; view: SeatView } | { ok: false; error: string };
  };
  return { db, call };
}
const ok = (r: { ok: true; view: SeatView } | { ok: false; error: string }) => {
  if (!r.ok) throw new Error(r.error);
  return r.view;
};

function config(game: RoomConfig['game'], seats: RoomConfig['seats'], variant?: string): RoomConfig {
  return { game, profiles: seats.map((_, i) => defaultProfile(i)), seats, timerOn: false, variant };
}

async function playOut(players: Awaited<ReturnType<typeof player>>[], code: string, seats: number[], limitMs: number, stop?: (v: SeatView) => boolean) {
  const t0 = Date.now();
  let v = ok(await players[0]!.call({ action: 'view', code }));
  while (v.phase === 'playing' && Date.now() - t0 < limitMs && !stop?.(v)) {
    const turn = v.turnSeat;
    const idx = turn === null ? -1 : seats.indexOf(turn);
    if (idx >= 0) {
      const mine = ok(await players[idx]!.call({ action: 'view', code }));
      const moves = ONLINE_GAMES[mine.config.game as OnlineGameId].rules.legalMoves(mine.game as never, turn!);
      const move = moves[Math.floor(Math.random() * moves.length)];
      const r = await players[idx]!.call({ action: 'move', code, version: mine.version, move });
      if (!r.ok && r.error !== 'stale') throw new Error(r.error);
    } else {
      const wake = Math.max(v.resumeAt, v.serverNow + 750) - v.serverNow;
      await wait(Math.max(0, wake));
      await players[0]!.call({ action: 'step', code });
    }
    v = ok(await players[0]!.call({ action: 'view', code }));
  }
  return v;
}

describe('live rooms', () => {
  it('Checkers (modern): create, join, live update, privacy, full game, play again', async () => {
    const a = await player();
    const b = await player();
    const created = ok(await a.call({ action: 'create', config: config('checkers', ['remote', 'remote'], 'modern'), name: 'Alpha' }));
    const code = created.code;
    expect(created.seat).toBe(0);

    // B listens live before joining.
    const seen: number[] = [];
    const ch = b.db.channel(`t-${code}`).on('postgres_changes', { event: '*', schema: 'public', table: 'room_views', filter: `room_code=eq.${code}` }, (p) => seen.push((p.new as { version: number }).version));
    await new Promise<void>((res) => ch.subscribe((s) => s === 'SUBSCRIBED' && res()));

    const joined = ok(await b.call({ action: 'join', code, name: 'Bravo' }));
    expect(joined.seat).toBe(1);
    expect(ok(await b.call({ action: 'join', code, name: 'Bravo' })).seat).toBe(1); // rejoin keeps the seat

    const third = await player();
    const full = await third.call({ action: 'join', code, name: 'Charlie' });
    expect(full.ok).toBe(false);

    expect((await b.call({ action: 'start', code })).ok).toBe(false); // only host
    const started = ok(await a.call({ action: 'start', code }));
    expect(started.phase).toBe('playing');
    expect(started.lock?.hash).toBeTruthy();
    expect(started.lock?.secret).toBeNull();
    expect((started.game as { traps: number[] }).traps).toEqual([]);

    // Database privacy with real RLS.
    const own = await b.db.from('room_views').select('seat').eq('room_code', code);
    expect(own.data?.map((r) => r.seat)).toEqual([1]);
    const secrets = await b.db.from('room_secrets').select('*').eq('room_code', code);
    expect(secrets.data ?? []).toEqual([]);
    const rooms = await b.db.from('rooms').select('*').eq('code', code);
    expect(rooms.data ?? []).toEqual([]);
    const outsider = await third.db.from('room_views').select('seat').eq('room_code', code);
    expect(outsider.data ?? []).toEqual([]);

    const end = await playOut([a, b], code, [0, 1], 240_000);
    expect(end.phase).toBe('over');
    expect(end.lock?.secret).toBeTruthy(); // revealed only at the end
    await wait(1500);
    expect(seen.length).toBeGreaterThan(3); // realtime delivered updates to B

    const again = ok(await a.call({ action: 'start', code }));
    expect(again.phase).toBe('playing');
    await b.db.removeChannel(ch);
  }, 300_000);

  it('Spades with two people and two computers: hidden hands, computer turns, trick pauses', async () => {
    const a = await player();
    const b = await player();
    const code = ok(await a.call({ action: 'create', config: { ...config('spades', ['remote', 'simple', 'remote', 'challenging']), settings: { removed: 'CH' } }, name: 'Alpha' })).code;
    ok(await b.call({ action: 'join', code, name: 'Bravo' }));
    ok(await a.call({ action: 'start', code }));
    const hands = (v: SeatView) => (v.game as { hands: string[][] }).hands;
    const va = ok(await a.call({ action: 'view', code }));
    const vb = ok(await b.call({ action: 'view', code }));
    expect(hands(va)[0]!.every((c) => c !== '??')).toBe(true);
    expect(hands(va).filter((_, i) => i !== 0).flat().every((c) => c === '??')).toBe(true);
    expect(hands(vb)[2]!.every((c) => c !== '??')).toBe(true);
    expect(hands(vb)[0]!.every((c) => c === '??')).toBe(true);
    expect((va.game as { seed: number }).seed).toBe(0);
    const startHand = (va.game as { handNo?: number }).handNo;
    // Play until the first hand is scored (or 6 minutes).
    const end = await playOut([a, b], code, [0, 2], 360_000, (v) => (v.game as { handNo?: number }).handNo !== startHand);
    console.log('spades reached phase', end.phase, 'version', end.version);
    expect(end.version).toBeGreaterThan(55);
  }, 420_000);
});

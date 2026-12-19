/**
 * Browser side of online rooms: guest sign-in, calls to /api/room, and live
 * updates of this player's seat view.
 *
 * When Supabase env vars are absent (local A/B review with no live APIs or
 * credentials), calls route to an in-browser local room referee with fictional
 * fixtures (`./localRooms`).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AnalyticsTrackRequest, GroupSyncRequest, GroupSyncResponse, RoomRequest, RoomResponse, SeatView, StatsResponse } from './protocol';
import { apiUrl, isNativeShell } from './origin';

const URL = import.meta.env.VITE_SUPABASE_SAME_ORIGIN === '1'
  ? globalThis.location?.origin
  : (import.meta.env.VITE_SUPABASE_URL as string | undefined);
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const localFixtureMode = !URL || !KEY;
export const onlineAvailable = true;

let client: Promise<SupabaseClient> | null = null;
let channels = 0;

/** Loaded on first use so one-screen play never downloads the Supabase library. */
function db(): Promise<SupabaseClient> {
  if (!URL || !KEY) return Promise.reject(new Error('Online rooms are not set up.'));
  client ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(URL, KEY));
  return client;
}

/** Signs in as a guest (no email) once per browser; the session is remembered. */
export async function ensureSignedIn(): Promise<string> {
  const auth = (await db()).auth;
  const { data } = await auth.getSession();
  if (data.session) return data.session.access_token;
  const { data: signed, error } = await auth.signInAnonymously();
  if (error || !signed.session) {
    throw new Error(
      error?.message?.toLowerCase().includes('anonymous')
        ? 'Guest sign-in is switched off in Supabase. Turn on Anonymous sign-ins (see setup steps).'
        : 'Could not sign in. Check your connection and try again.',
    );
  }
  return signed.session.access_token;
}

export async function roomCall(req: Exclude<RoomRequest, { action: 'stats' } | { action: 'group' } | { action: 'event' }>): Promise<RoomResponse> {
  if (localFixtureMode && isNativeShell()) {
    // A phone build must never pretend: demo rooms exist only on that phone and guests cannot find them.
    return { ok: false, error: 'This app build is missing its connection to the game server. Please update the app.' };
  }
  if (localFixtureMode) {
    const { localRoomCall } = await import('./localRooms');
    return localRoomCall(req);
  }
  return post<RoomResponse>(req);
}

/** Syncs a persistent Friend Group ("Table") leaderboard via /api/room when online. */
export async function groupCall(req: GroupSyncRequest): Promise<GroupSyncResponse> {
  if (localFixtureMode) return { ok: false, error: 'offline' };
  return post<GroupSyncResponse>(req);
}

/** Fire-and-forget anonymous telemetry event via /api/room when online. */
export async function eventCall(req: AnalyticsTrackRequest): Promise<void> {
  if (localFixtureMode) return;
  try {
    await post<{ ok: boolean }>(req);
  } catch {
    /* telemetry must never disrupt gameplay */
  }
}

/** Everyone's saved wins and losses. */
export async function statsCall(): Promise<StatsResponse> {
  if (localFixtureMode) {
    const { localStatsCall } = await import('./localRooms');
    return localStatsCall();
  }
  return post<StatsResponse>({ action: 'stats' });
}

async function post<T extends { ok: boolean }>(req: RoomRequest): Promise<T | { ok: false; error: string }> {
  let token: string;
  try {
    token = await ensureSignedIn();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  try {
    const res = await fetch(apiUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(req),
    });
    const body = (await res.json().catch(() => null)) as T | null;
    return body ?? { ok: false, error: `Server error (${res.status}). Try again.` };
  } catch {
    return { ok: false, error: 'No connection. Check your internet and try again.' };
  }
}

/**
 * Calls `onView` whenever this seat's view changes in the database. Realtime
 * gets the signed-in token so the database's per-seat rules apply.
 * Returns an unsubscribe function.
 */
export async function watchSeat(code: string, seat: number, onView: (v: SeatView) => void, onStatus: (live: boolean) => void): Promise<() => void> {
  if (localFixtureMode) {
    const { localWatchSeat } = await import('./localRooms');
    return localWatchSeat(code, seat, onView, onStatus);
  }
  const d = await db();
  d.realtime.setAuth(await ensureSignedIn());
  const channel = d
    .channel(`room-${code}-${seat}-${++channels}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'room_views', filter: `room_code=eq.${code}` },
      (payload) => {
        const row = payload.new as { seat?: number; view?: SeatView } | undefined;
        if (row?.seat === seat && row.view) onView(row.view);
      },
    )
    .subscribe((status) => onStatus(status === 'SUBSCRIBED'));
  return () => {
    void d.removeChannel(channel);
  };
}

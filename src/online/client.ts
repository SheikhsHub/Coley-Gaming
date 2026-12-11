/**
 * Browser side of online rooms: guest sign-in, calls to /api/room, and live
 * updates of this player's seat view.
 *
 * Only the public project URL and publishable key are used here. They are
 * meant to be public; the database rules decide what this browser may read.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RoomRequest, RoomResponse, SeatView, StatsResponse } from './protocol';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const onlineAvailable = Boolean(URL && KEY);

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

export function roomCall(req: Exclude<RoomRequest, { action: 'stats' }>): Promise<RoomResponse> {
  return post<RoomResponse>(req);
}

/** Everyone's saved wins and losses. */
export function statsCall(): Promise<StatsResponse> {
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
    const res = await fetch('/api/room', {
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

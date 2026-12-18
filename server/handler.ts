/**
 * Room server (Vercel function): POST /api/room. Bundled into api/room.js by
 * `npm run build` (Vercel cannot load extensionless TypeScript imports).
 *
 * Needs two settings in the Vercel project:
 *   VITE_SUPABASE_URL      public project URL (already set)
 *   SUPABASE_SECRET_KEY    secret key, added by the owner as Sensitive.
 *                          Never sent to browsers, never committed.
 */
import { createClient } from '@supabase/supabase-js';
import { createRoomService } from './rooms';
import { supabaseStore } from './supabaseStore';
import { supabaseStats } from './supabaseStats';
import { handleGroupSync } from './supabaseGroups';
import { handleEventTrack } from './supabaseEvents';
import { createStatsService } from './stats';
import type { RoomRequest } from '../src/online/protocol';

declare const process: { env: Record<string, string | undefined> };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

function service() {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return { db, rooms: createRoomService(supabaseStore(db), undefined, createStatsService(supabaseStats(db))) };
}

let cached: ReturnType<typeof service> = null;

// The native iOS shell serves the bundled app from these origins and calls
// this endpoint cross-origin. Mirrors NATIVE_ORIGINS in src/online/origin.ts.
// The web app is same-origin and needs no CORS headers.
const NATIVE_ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'http://localhost']);

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin') ?? '';
  if (!NATIVE_ORIGINS.has(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET() {
  // Health check: says whether the server is configured, nothing more.
  return json({ ok: true, configured: Boolean(process.env.VITE_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) });
}

export async function POST(request: Request) {
  const res = await handlePost(request);
  for (const [k, v] of Object.entries(corsHeaders(request))) res.headers.set(k, v);
  return res;
}

async function handlePost(request: Request): Promise<Response> {
  cached ??= service();
  if (!cached) return json({ ok: false, error: 'Online rooms are not set up yet (server key missing).' }, 503);

  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ ok: false, error: 'Please sign in again.' }, 401);
  const { data, error } = await cached.db.auth.getUser(token);
  if (error || !data.user) return json({ ok: false, error: 'Please sign in again.' }, 401);

  const raw = await request.text();
  if (raw.length > 20_000) return json({ ok: false, error: 'Request too large.' }, 413);
  let body: RoomRequest;
  try {
    body = JSON.parse(raw) as RoomRequest;
  } catch {
    return json({ ok: false, error: 'Bad request.' }, 400);
  }

  try {
    if (body?.action === 'stats') return json(await cached.rooms.table());
    if (body?.action === 'group') {
      const res = await handleGroupSync(cached.db, data.user.id, body);
      return json(res, res.ok ? 200 : 400);
    }
    if (body?.action === 'event') {
      return json(await handleEventTrack(cached.db, data.user.id, body));
    }
    const result = await cached.rooms.handle(data.user.id, body);
    return json(result, result.ok ? 200 : 400);
  } catch (e) {
    console.error('room error', e);
    return json({ ok: false, error: 'Something went wrong on the server. Try again.' }, 500);
  }
}

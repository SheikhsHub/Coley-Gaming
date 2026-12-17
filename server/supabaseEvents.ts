/**
 * Server-side anonymous analytics writer via Supabase (/api/room action: 'event').
 * Gracefully no-ops if app_events has not been migrated yet so gameplay is never affected.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AnalyticsTrackRequest } from '../src/online/protocol';

const ALLOWED_EVENTS = new Set([
  'screen_view',
  'game_open',
  'game_start',
  'game_win',
  'daily_complete',
  'room_create',
  'room_join',
  'group_create',
  'group_join',
]);

export async function handleEventTrack(
  db: SupabaseClient,
  userId: string,
  req: AnalyticsTrackRequest,
): Promise<{ ok: true }> {
  const event = String(req.event ?? '').trim();
  if (!ALLOWED_EVENTS.has(event)) return { ok: true };

  // Keep props flat, small, and free of long free-text strings.
  const cleanProps: Record<string, string | number | boolean> = {};
  if (req.props && typeof req.props === 'object') {
    for (const [k, v] of Object.entries(req.props).slice(0, 8)) {
      if (typeof v === 'boolean' || typeof v === 'number') cleanProps[k.slice(0, 24)] = v;
      else if (typeof v === 'string') cleanProps[k.slice(0, 24)] = v.slice(0, 64);
    }
  }

  try {
    await db.from('app_events').insert({
      user_id: userId,
      event,
      props: cleanProps,
    });
  } catch {
    /* table not migrated yet or transient DB hiccup: never fail gameplay */
  }
  return { ok: true };
}

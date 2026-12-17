/**
 * Server-side persistence for Friend Groups ("Tables") via Supabase.
 * Uses the service key inside /api/room so writes stay gated behind verified
 * anonymous guest sessions while reads stay scoped by exact group code.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GroupSyncRequest, GroupSyncResponse } from '../src/online/protocol';

const CODE_RE = /^[A-Z0-9]{4,6}$/;
const VALID_ANCHORS = new Set(['redherring', 'crosswords', 'settable']);

export async function handleGroupSync(
  db: SupabaseClient,
  userId: string,
  req: GroupSyncRequest,
): Promise<GroupSyncResponse> {
  const code = String(req.code ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  if (!CODE_RE.test(code)) return { ok: false, error: 'Invalid table code.' };

  const cleanName = String(req.name ?? '').trim().slice(0, 28);
  const displayName = String(req.memberName ?? '').trim().slice(0, 16) || 'Player';
  const completed = Array.isArray(req.completedToday)
    ? [...new Set(req.completedToday.filter((id) => VALID_ANCHORS.has(id)))]
    : [];
  const streak = Math.max(0, Math.min(3650, Math.floor(Number(req.streak) || 0)));
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(req.today ?? ''))
    ? String(req.today)
    : new Date().toISOString().slice(0, 10);

  // Check if the group already exists.
  const { data: existing, error: findErr } = await db
    .from('friend_groups')
    .select('code, name, created_at')
    .eq('code', code)
    .maybeSingle();

  if (findErr) {
    return { ok: false, error: 'Groups sync unavailable right now.' };
  }

  let groupRow = existing as { code: string; name: string; created_at: string } | null;

  if (!groupRow) {
    const insertName = cleanName || `Table ${code}`;
    const { data: created, error: createErr } = await db
      .from('friend_groups')
      .upsert({ code, name: insertName, created_by: userId }, { onConflict: 'code' })
      .select('code, name, created_at')
      .single();
    if (createErr || !created) {
      return { ok: false, error: 'Could not save table.' };
    }
    groupRow = created as { code: string; name: string; created_at: string };
  }

  // Upsert this player's daily progress for today.
  const { error: memberErr } = await db.from('friend_group_members').upsert(
    {
      group_code: code,
      member_id: userId,
      display_name: displayName,
      completed_today: completed,
      streak,
      updated_day: today,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'group_code,member_id' },
  );

  if (memberErr) {
    return { ok: false, error: 'Could not update table progress.' };
  }

  const { data: members, error: listErr } = await db
    .from('friend_group_members')
    .select('display_name, completed_today, streak, updated_day')
    .eq('group_code', code)
    .order('updated_at', { ascending: false })
    .limit(24);

  if (listErr) {
    return { ok: false, error: 'Could not load table members.' };
  }

  return {
    ok: true,
    group: {
      code: groupRow.code,
      name: groupRow.name,
      createdAt: Date.parse(groupRow.created_at) || Date.now(),
      members: ((members ?? []) as { display_name: string; completed_today: string[] | null; streak: number; updated_day: string }[]).map(
        (m) => ({
          name: m.display_name,
          completedToday: m.updated_day === today ? (m.completed_today ?? []).filter((id) => VALID_ANCHORS.has(id)) : [],
          streak: m.streak ?? 0,
          updatedDay: m.updated_day,
        }),
      ),
    },
  };
}

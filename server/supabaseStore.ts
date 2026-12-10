/** RoomStore backed by Supabase (server only: uses the secret key). */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RoomRecord, RoomStore } from './rooms';

export function supabaseStore(db: SupabaseClient): RoomStore {
  return {
    async load(code) {
      const { data, error } = await db.rpc('cg_load_room', { p_code: code });
      if (error) throw new Error(`load failed: ${error.message}`);
      return (data as RoomRecord | null) ?? null;
    },
    async save(room, expected, views) {
      const { data, error } = await db.rpc('cg_save_room', { p_room: room, p_expected: expected, p_views: views });
      if (error) throw new Error(`save failed: ${error.message}`);
      return data === true;
    },
  };
}

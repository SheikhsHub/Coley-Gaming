/** StatsStore backed by Supabase (server only: uses the secret key; browsers cannot read these tables). */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlayerRow, StatsStore } from './stats';

interface PlayerDb {
  id: string;
  name_key: string;
  name: string;
  pin_salt: string;
  pin_hash: string;
  failed_tries: number;
  locked_until: string | null;
}

const toRow = (p: PlayerDb): PlayerRow => ({
  id: p.id,
  nameKey: p.name_key,
  name: p.name,
  pinSalt: p.pin_salt,
  pinHash: p.pin_hash,
  failedTries: p.failed_tries,
  lockedUntil: p.locked_until ? Date.parse(p.locked_until) : null,
});

const check = (what: string, error: { message: string; code?: string } | null) => {
  if (error) throw new Error(`${what} failed: ${error.message}`);
};

export function supabaseStats(db: SupabaseClient): StatsStore {
  return {
    async findPlayer(key) {
      const { data, error } = await db.from('players').select('*').eq('name_key', key).maybeSingle();
      check('find player', error);
      return data ? toRow(data as PlayerDb) : null;
    },
    async createPlayer(row) {
      const { data, error } = await db
        .from('players')
        .insert({ name_key: row.nameKey, name: row.name, pin_salt: row.pinSalt, pin_hash: row.pinHash })
        .select('*')
        .maybeSingle();
      if (error?.code === '23505') return null; // name taken a moment ago
      check('create player', error);
      return data ? toRow(data as PlayerDb) : null;
    },
    async setTries(id, failedTries, lockedUntil) {
      const { error } = await db
        .from('players')
        .update({ failed_tries: failedTries, locked_until: lockedUntil ? new Date(lockedUntil).toISOString() : null })
        .eq('id', id);
      check('set tries', error);
    },
    async deviceGet(userId) {
      const { data, error } = await db.from('player_devices').select('player_id, players(name_key)').eq('user_id', userId).maybeSingle();
      check('device get', error);
      const d = data as { player_id: string; players: { name_key: string } | null } | null;
      return d?.players ? { playerId: d.player_id, nameKey: d.players.name_key } : null;
    },
    async devicePut(userId, playerId) {
      const { error } = await db.from('player_devices').upsert({ user_id: userId, player_id: playerId, linked_at: new Date().toISOString() });
      check('device put', error);
    },
    async record(rows) {
      const { error } = await db.from('player_results').upsert(
        rows.map((r) => ({ player_id: r.playerId, game: r.game, outcome: r.outcome, room_code: r.roomCode, room_version: r.roomVersion })),
        { onConflict: 'player_id,room_code,room_version', ignoreDuplicates: true },
      );
      check('record', error);
    },
    async results() {
      const { data, error } = await db.from('player_results').select('player_id, game, outcome, players(name)').limit(20000);
      check('results', error);
      return ((data ?? []) as unknown as { player_id: string; game: string; outcome: 'win' | 'loss' | 'draw'; players: { name: string } | null }[]).map((r) => ({
        playerId: r.player_id,
        name: r.players?.name ?? 'Player',
        game: r.game,
        outcome: r.outcome,
      }));
    },
  };
}

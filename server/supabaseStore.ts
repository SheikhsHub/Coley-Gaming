/** RoomStore backed by Supabase (server only: uses the secret key). */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RoomConfig } from '../src/online/protocol';
import type { RoomRecord, RoomStore } from './rooms';

interface StoreMeta {
  readyIds?: string[];
  host?: string;
  departed?: RoomRecord['departed'];
  pauseBanks?: RoomRecord['pauseBanks'];
  paused?: RoomRecord['paused'];
  pausedDeadlineLeft?: RoomRecord['pausedDeadlineLeft'];
  forfeitedSeat?: RoomRecord['forfeitedSeat'];
  sketchPromptHistory?: RoomRecord['sketchPromptHistory'];
  lowBatteryHistory?: RoomRecord['lowBatteryHistory'];
  eventSeq?: RoomRecord['eventSeq'];
}

type StoredConfig = RoomConfig & { __storeMeta?: StoreMeta };

/**
 * Packs server-only room state (including member `ready` flags and live pause banks)
 * inside `config.__storeMeta` so it survives `cg_save_room` / `cg_load_room` even on
 * databases that have not yet run a schema migration. `views` are passed untouched, so
 * `__storeMeta` is never exposed to clients.
 */
export function packRoomForStorage(room: RoomRecord): RoomRecord {
  const readyIds = room.members.filter((m) => m.ready).map((m) => m.userId);
  const meta: StoreMeta = {
    readyIds,
    host: room.host,
    ...(room.departed !== undefined ? { departed: room.departed } : {}),
    ...(room.pauseBanks !== undefined ? { pauseBanks: room.pauseBanks } : {}),
    ...(room.paused !== undefined ? { paused: room.paused } : {}),
    ...(room.pausedDeadlineLeft !== undefined ? { pausedDeadlineLeft: room.pausedDeadlineLeft } : {}),
    ...(room.forfeitedSeat !== undefined ? { forfeitedSeat: room.forfeitedSeat } : {}),
    ...(room.sketchPromptHistory !== undefined ? { sketchPromptHistory: room.sketchPromptHistory } : {}),
    ...(room.lowBatteryHistory !== undefined ? { lowBatteryHistory: room.lowBatteryHistory } : {}),
    ...(room.eventSeq !== undefined ? { eventSeq: room.eventSeq } : {}),
  };
  const config: StoredConfig = { ...room.config, __storeMeta: meta };
  return { ...room, config };
}

/** Strips `config.__storeMeta` and re-hydrates member `ready` flags and room metadata. */
export function unpackRoomFromStorage(raw: RoomRecord | null): RoomRecord | null {
  if (!raw) return null;
  const rawConfig = (raw.config ?? {}) as StoredConfig;
  const { __storeMeta: meta, ...cleanConfig } = rawConfig;
  const readySet = new Set(meta?.readyIds ?? []);
  const members = (raw.members ?? []).map((m) =>
    m.ready || readySet.has(m.userId) ? { ...m, ready: true } : m,
  );
  return {
    ...raw,
    host: meta?.host ?? raw.host,
    config: cleanConfig as RoomConfig,
    members,
    ...(meta?.departed !== undefined ? { departed: meta.departed } : {}),
    ...(meta?.pauseBanks !== undefined ? { pauseBanks: meta.pauseBanks } : {}),
    ...(meta?.paused !== undefined ? { paused: meta.paused } : {}),
    ...(meta?.pausedDeadlineLeft !== undefined ? { pausedDeadlineLeft: meta.pausedDeadlineLeft } : {}),
    ...(meta?.forfeitedSeat !== undefined ? { forfeitedSeat: meta.forfeitedSeat } : {}),
    ...(meta?.sketchPromptHistory !== undefined ? { sketchPromptHistory: meta.sketchPromptHistory } : {}),
    ...(meta?.lowBatteryHistory !== undefined ? { lowBatteryHistory: meta.lowBatteryHistory } : {}),
    ...(meta?.eventSeq !== undefined ? { eventSeq: meta.eventSeq } : {}),
  };
}

export function supabaseStore(db: SupabaseClient): RoomStore {
  return {
    async load(code) {
      const { data, error } = await db.rpc('cg_load_room', { p_code: code });
      if (error) throw new Error(`load failed: ${error.message}`);
      return unpackRoomFromStorage((data as RoomRecord | null) ?? null);
    },
    async save(room, expected, views) {
      const { data, error } = await db.rpc('cg_save_room', {
        p_room: packRoomForStorage(room),
        p_expected: expected,
        p_views: views,
      });
      if (error) throw new Error(`save failed: ${error.message}`);
      return data === true;
    },
  };
}

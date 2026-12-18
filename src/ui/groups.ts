/**
 * Persistent Friend Groups ("Tables") for All Here.
 *
 * Lets a host create one reusable Group link (/?group=CODE) so friends & family
 * compare daily Red Herring / Crosswise / Set the Table completions Monday–Friday
 * and launch live rooms together on weekends. Stored locally now with a clean
 * schema ready to sync over Supabase Realtime in Sprint 3.
 */
import { dateKey } from '../games/redherring/dailyCore';
import { groupCall } from '../online/client';
import type { DailyAnchorId } from './dailyProgress';
import { shareOrigin } from '../online/origin';

export interface GroupMember {
  name: string;
  /** Daily anchor ids completed today (YYYY-MM-DD). */
  completedToday: DailyAnchorId[];
  streak: number;
  updatedDay: string;
}

export interface FriendGroup {
  code: string;
  name: string;
  createdAt: number;
  members: GroupMember[];
}

const GROUPS_KEY = 'allhere.groups.v1';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateGroupCode(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]!;
  }
  return out;
}

export function normaliseGroupCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function groupLink(code: string, name?: string): string {
  const base = `${shareOrigin()}/?group=${encodeURIComponent(code)}`;
  return name ? `${base}&gname=${encodeURIComponent(name)}` : base;
}

export function loadGroups(): FriendGroup[] {
  try {
    const raw = localStorage.getItem(GROUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as FriendGroup[]) : [];
  } catch {
    return [];
  }
}

export function saveGroups(groups: FriendGroup[]): void {
  try {
    localStorage.setItem(GROUPS_KEY, JSON.stringify(groups));
  } catch {
    /* storage unavailable */
  }
}

export function createGroup(
  groupName: string,
  myName: string,
  myCompleted: DailyAnchorId[],
  myStreak: number,
  today = dateKey(),
): FriendGroup {
  const cleanName = groupName.trim().slice(0, 28) || 'Our Table';
  const cleanMe = myName.trim().slice(0, 16) || 'You';
  const group: FriendGroup = {
    code: generateGroupCode(),
    name: cleanName,
    createdAt: Date.now(),
    members: [{ name: cleanMe, completedToday: [...myCompleted], streak: myStreak, updatedDay: today }],
  };
  const existing = loadGroups();
  saveGroups([group, ...existing]);
  return group;
}

export function joinOrUpdateGroup(
  codeRaw: string,
  groupName: string | undefined,
  myName: string,
  myCompleted: DailyAnchorId[],
  myStreak: number,
  today = dateKey(),
): FriendGroup | null {
  const code = normaliseGroupCode(codeRaw);
  if (code.length < 4) return null;
  const cleanMe = myName.trim().slice(0, 16) || 'You';
  const groups = loadGroups();
  const idx = groups.findIndex((g) => g.code === code);
  if (idx >= 0) {
    const cur = groups[idx]!;
    const others = cur.members.filter((m) => m.name.toLowerCase() !== cleanMe.toLowerCase());
    const updated: FriendGroup = {
      ...cur,
      members: [{ name: cleanMe, completedToday: [...myCompleted], streak: myStreak, updatedDay: today }, ...others],
    };
    const next = [...groups];
    next[idx] = updated;
    saveGroups(next);
    return updated;
  }
  const created: FriendGroup = {
    code,
    name: (groupName?.trim().slice(0, 28)) || `Table ${code}`,
    createdAt: Date.now(),
    members: [{ name: cleanMe, completedToday: [...myCompleted], streak: myStreak, updatedDay: today }],
  };
  saveGroups([created, ...groups]);
  return created;
}

export function leaveGroup(code: string): FriendGroup[] {
  const next = loadGroups().filter((g) => g.code !== code);
  saveGroups(next);
  return next;
}

export function groupShareText(group: FriendGroup, myCompleted: DailyAnchorId[], myStreak: number): string {
  const done = myCompleted.length;
  const streakPart = myStreak > 0 ? ` · ${myStreak}-day streak` : '';
  return `All Here · ${group.name}\nToday's Table: ${done}/3 done${streakPart}\nJoin our table: ${groupLink(group.code, group.name)}`;
}

/**
 * Syncs this group's daily progress with Supabase via /api/room when online,
 * merging live friend scores back into localStorage. Fails quietly offline.
 */
export async function syncGroupRemote(
  group: Pick<FriendGroup, 'code' | 'name'>,
  myName: string,
  myCompleted: DailyAnchorId[],
  myStreak: number,
  today = dateKey(),
): Promise<FriendGroup | null> {
  try {
    const res = await groupCall({
      action: 'group',
      code: group.code,
      name: group.name,
      memberName: myName.trim().slice(0, 16) || 'You',
      completedToday: myCompleted,
      streak: myStreak,
      today,
    });
    if (!res.ok) return null;
    const synced: FriendGroup = {
      code: res.group.code,
      name: res.group.name,
      createdAt: res.group.createdAt,
      members: res.group.members.map((m) => ({
        name: m.name,
        completedToday: m.completedToday as DailyAnchorId[],
        streak: m.streak,
        updatedDay: m.updatedDay,
      })),
    };
    const existing = loadGroups().filter((g) => g.code !== synced.code);
    saveGroups([synced, ...existing]);
    return synced;
  } catch {
    return null;
  }
}

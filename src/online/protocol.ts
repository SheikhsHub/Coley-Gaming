/**
 * Shapes shared by the browser and the room server (`api/room.ts`).
 *
 * The server keeps the full game in a table no browser can read. Each seated
 * player receives a view of the game with other players' secrets removed
 * (card hands, mine and trap maps, the deal seed).
 */
import type { AiLevel, GameEvent, GameStatus, Seat } from '../engine/types';
import type { PlayerProfile } from '../ui/players';

export type OnlineGameId = 'settable' | 'stash' | 'five-dice' | 'spades' | 'ultimate-ttt' | 'checkers' | 'morris' | 'go' | 'cornered' | 'imposter' | 'mystery' | 'sketch' | 'gofish' | 'four' | 'ttt' | 'war' | 'ludi' | 'dominoes' | 'hangman' | 'bingo' | 'riddles' | 'thinktwice' | 'hiddenlink' | 'clockclash' | 'tug' | 'lowbattery' | 'memoryvault' | 'grammar' | 'crosswords' | 'redherring' | 'chess';

/** A room made from the lobby before anyone picks a game: people gather, then the host picks. */
export const OPEN_ROOM = 'open' as const;
/** Most people an open room holds: the biggest online game (Imposter, Murder Mystery). */
export const OPEN_ROOM_MAX = 8;
export type RoomGameId = OnlineGameId | typeof OPEN_ROOM;
export const isOpenRoom = (c: Pick<RoomConfig, 'game'>) => c.game === OPEN_ROOM;

/** What the host chose at setup. Seats of kind 'remote' are filled by people joining. */
export interface RoomConfig {
  game: RoomGameId;
  profiles: PlayerProfile[];
  seats: ('remote' | AiLevel)[];
  timerOn: boolean;
  variant?: string;
  settings?: Record<string, string>;
}

export interface Member {
  userId: string;
  seat: Seat;
  name: string;
  /** This person locked in their name: their wins and losses are being saved. */
  stats?: boolean;
  /** In the pre-game lobby: every seated player must tap Ready before the game starts. */
  ready?: boolean;
}

/** Each human player gets a 3-minute pause allotment per live human-to-human match. */
export const PAUSE_BANK_MS = 3 * 60 * 1000;

export interface RoomPause {
  seat: Seat;
  name: string;
  startedAt: number;
  expiresAt: number;
}

/** One player's saved record across online room games. */
export interface PlayerStats {
  name: string;
  wins: number;
  losses: number;
  draws: number;
  /** By game id. */
  games: Record<string, { wins: number; losses: number; draws: number }>;
}

export type RoomPhase = 'lobby' | 'playing' | 'over';

/**
 * Table screens (a shared TV or laptop) and spectators hold seats from 100 up.
 * They see the table with every hand face down, never play, and keep no stats.
 */
export const TABLE_SEAT = 100;
export const MAX_TABLE_SCREENS = 4;
export const isTableSeat = (seat: Seat) => seat >= TABLE_SEAT;

/** Everything one seat's device needs to draw the game. */
export interface SeatView<S = unknown> {
  code: string;
  /** The seat this view belongs to (the device's own seat). */
  seat: Seat;
  version: number;
  phase: RoomPhase;
  config: RoomConfig;
  members: Member[];
  host: string;
  /** Null in the lobby. */
  game: S | null;
  status: GameStatus;
  turnSeat: Seat | null;
  /** Earliest server time a computer can act. */
  computerAt?: number;
  /** Epoch ms when the current turn ends (server clock), or null. */
  deadline: number | null;
  /** Computers and timeouts wait until this time (pauses after a trick or hand). */
  resumeAt: number;
  lastEvents: GameEvent[];
  /** Rises only when lastEvents holds new events; stays put when an update repeats the old ones. */
  eventSeq?: number;
  /** Fair-play lock for hidden mines/traps; the secret appears only when the game is over. */
  lock: { hash: string; secret: string | null; map: number[] | null } | null;
  /** Server clock when this view was made; lets the browser correct its own clock. */
  serverNow: number;
  /** Who left the room recently, newest last, so every phone can say so. */
  departed?: { name: string; at: number }[];
  /** Remaining pause milliseconds per seat for this match (3 min per human seat). */
  pauseBanks?: number[];
  /** Active pause window if a player stepped away, or null. */
  paused?: RoomPause | null;
  /** Seat that forfeited because their 3-minute pause expired, if any. */
  forfeitedSeat?: Seat | null;
}

export type RoomRequest =
  | { action: 'create'; config: RoomConfig; name: string; recent?: string[] }
  /** Room first: a room with no game yet; the host picks one once people have joined. */
  | { action: 'open'; name: string }
  | { action: 'join'; code: string; name: string }
  /** Join as a table screen or spectator (games with a shared table, such as Spades). */
  | { action: 'watch'; code: string; name: string }
  | { action: 'view'; code: string }
  | { action: 'identity'; code: string; icon: PlayerProfile['icon']; colour: PlayerProfile['colour'] }
  /** Toggle or set Ready status in the pregame lobby. */
  | { action: 'ready'; code: string; ready?: boolean }
  | { action: 'start'; code: string }
  /** Pause a live human-to-human game using the caller's 3-minute allotment. */
  | { action: 'pause'; code: string }
  /** Resume a paused game before the 3-minute allotment expires. */
  | { action: 'resume'; code: string }
  /** Leave the room for good: the seat goes, and everyone is told. */
  | { action: 'leave'; code: string }
  /** Ends the current game; everyone returns to the room lobby. */
  | { action: 'lobby'; code: string }
  /** In the lobby: choose another game for the same people. */
  | { action: 'switch'; code: string; config: { game: OnlineGameId; variant?: string; settings?: Record<string, string>; timerOn?: boolean; computerLevel?: AiLevel }; recent?: string[] }
  | { action: 'move'; code: string; version: number; move: unknown }
  | { action: 'tick'; code: string }
  /** Lock in this member's name with a 4-digit PIN so their results are saved. */
  | { action: 'lockin'; code: string; pin: string }
  /** Everyone's saved record. */
  | { action: 'stats' }
  /** Sync a persistent Friend Group ("Table") leaderboard over Supabase. */
  | GroupSyncRequest
  /** Fire-and-forget anonymous product telemetry event. */
  | AnalyticsTrackRequest
  | { action: 'step'; code: string };

export interface AnalyticsTrackRequest {
  action: 'event';
  event: string;
  props?: Record<string, string | number | boolean>;
}

export interface GroupSyncRequest {
  action: 'group';
  code: string;
  name?: string;
  memberName: string;
  completedToday: string[];
  streak: number;
  today: string;
}

export interface SyncedGroupView {
  code: string;
  name: string;
  createdAt: number;
  members: { name: string; completedToday: string[]; streak: number; updatedDay: string }[];
}

export type GroupSyncResponse = { ok: true; group: SyncedGroupView } | { ok: false; error: string };
export type RoomResponse = { ok: true; view: SeatView; notice?: string } | { ok: false; error: string };
export type StatsResponse = { ok: true; players: PlayerStats[] } | { ok: false; error: string };

/** Unambiguous letters and digits (no 0/O, 1/I/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/;

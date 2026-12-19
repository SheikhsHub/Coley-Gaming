import { isAiLevel } from '../src/engine/types';
/**
 * Online rooms: the referee for remote play.
 *
 * Runs only on the server (Vercel function). It holds the full game, applies
 * moves with the same rules modules as one-screen play, runs the turn timer
 * and computer players, and writes each seat a view with other players'
 * secrets removed. Browsers never receive another player's hand, the mine or
 * trap map before the game ends, or the Spades deal seed.
 *
 * Storage is injected (`RoomStore`) so this file is tested without a database.
 */
import { mayMove, playComputerTurn, playMove, startSession, tick, type SeatController, type SessionState } from '../src/engine/session';
import { createTimer } from '../src/engine/timer';
import { commit, generateSecret } from '../src/engine/fairplay';
import { cryptoRng } from '../src/engine/rng';
import type { Rng, Seat } from '../src/engine/types';
import { PLAYER_COLOURS, PLAYER_ICONS, isPlayerIcon, type PlayerProfile } from '../src/ui/players';
import { ONLINE_GAMES, isOnlineGame } from '../src/online/registry';
import { gameById } from '../src/games/catalog';
import type { LbRoomState } from '../src/games/lowbattery/room';
import { sketchRoomOptions, type SketchRoomState } from '../src/games/sketch/room';
import { carryOver, isChessState } from '../src/games/chess/rules';
import { issuedPrompts } from '../src/games/sketch/rules';
import { StatsError, outcomes, type ResultRow, type StatsService } from './stats';
import {
  CODE_ALPHABET,
  CODE_RE,
  MAX_TABLE_SCREENS,
  OPEN_ROOM,
  OPEN_ROOM_MAX,
  PAUSE_BANK_MS,
  TABLE_SEAT,
  isOpenRoom,
  isTableSeat,
  type OnlineGameId,
  type Member,
  type RoomConfig,
  type RoomPause,
  type RoomPhase,
  type RoomRequest,
  type RoomResponse,
  type SeatView,
  type StatsResponse,
} from '../src/online/protocol';

/** A member as the server keeps it: the saved-player link never leaves the server. */
export interface RoomMember extends Member {
  playerId?: string | null;
}

export interface RoomRecord {
  code: string;
  host: string;
  config: RoomConfig;
  phase: RoomPhase;
  version: number;
  members: RoomMember[];
  session: SessionState<unknown> | null;
  /** Server-only prompt history when the group returns to the lobby. */
  sketchPromptHistory?: string[];
  lowBatteryHistory?: string[];
  lock: { hash: string; secret: string; map: number[] } | null;
  /** Who left recently (kept short), shown to everyone still in the room. */
  departed?: { name: string; at: number }[];
  /** Remaining pause allotment per seat (3 minutes per human seat in live H2H matches). */
  pauseBanks?: number[];
  /** Currently active pause window if a player stepped away. */
  paused?: RoomPause | null;
  /** Saved remaining ms on the turn deadline while paused, restored on resume. */
  pausedDeadlineLeft?: number | null;
  /** Seat that forfeited due to pause expiration, if any. */
  forfeitedSeat?: Seat | null;
  /** Counts changes to the session's event list, so repeats of an old event (pause, resume) can be told from new ones. */
  eventSeq?: number;
  /** Computers and timeouts wait until this time. */
  resumeAt: number;
  updatedAt: number;
}

export interface RoomStore {
  load(code: string): Promise<RoomRecord | null>;
  /**
   * Saves the room and every seat's view. `expectedVersion` null means create
   * (fails if the code is taken). Returns false if someone else saved first.
   */
  save(room: RoomRecord, expectedVersion: number | null, views: { seat: Seat; view: SeatView }[]): Promise<boolean>;
}

export interface RoomDeps {
  now: () => number;
  rng: Rng;
}

export const COMPUTER_DELAY_MS = 700;
const MAX_NAME = 24;
const MAX_MOVE_BYTES = 2000;

class RoomError extends Error {}
const fail = (msg: string): never => {
  throw new RoomError(msg);
};

function cleanName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
  return name || fail('Please type a name.');
}

function cleanConfig(raw: unknown): RoomConfig {
  const c = (raw ?? {}) as Partial<RoomConfig>;
  if (typeof c.game !== 'string' || !isOnlineGame(c.game)) fail('That game cannot be played online.');
  const game = ONLINE_GAMES[c.game as OnlineGameId];
  const seats = Array.isArray(c.seats) ? c.seats : [];
  if (seats.length < game.rules.minPlayers || seats.length > game.rules.maxPlayers) fail('Wrong number of players for this game.');
  if (!seats.every((s) => s === 'remote' || isAiLevel(s))) fail('Unknown player type.');
  if (!seats.includes('remote')) fail('At least one seat must be for a person.');
  if (game.humansOnly && !seats.every((s) => s === 'remote')) fail('This game is for people only.');
  const profiles = Array.isArray(c.profiles) ? c.profiles : [];
  if (profiles.length !== seats.length) fail('Each seat needs a player.');
  const colours = PLAYER_COLOURS.map((x) => x.id as string);
  const clean: PlayerProfile[] = profiles.map((p, i) => ({
    name: (typeof p?.name === 'string' && p.name.trim().slice(0, MAX_NAME)) || `Player ${i + 1}`,
    icon: isPlayerIcon(p?.icon) ? p.icon : PLAYER_ICONS[i % PLAYER_ICONS.length]!.id,
    colour: (colours.includes(p?.colour) ? p.colour : colours[i % colours.length]) as PlayerProfile['colour'],
  }));
  const settings: Record<string, string> = {};
  for (const [k, v] of Object.entries(c.settings ?? {})) if (typeof v === 'string' && k.length < 20 && v.length < 20) settings[k] = v;
  return {
    game: c.game as OnlineGameId,
    profiles: clean,
    seats: seats as RoomConfig['seats'],
    timerOn: !!game.rules.nextDeadline || (!gameById(c.game as string)?.selfPaced && c.timerOn !== false),
    variant: typeof c.variant === 'string' ? c.variant.slice(0, 20) : undefined,
    settings,
  };
}

/** A profile for a new seat: an icon and colour no other seat uses. */
function freshProfile(taken: PlayerProfile[], name: string): PlayerProfile {
  const icon = PLAYER_ICONS.map((i) => i.id).find((id) => !taken.some((p) => p.icon === id)) ?? PLAYER_ICONS[0]!.id;
  const colour = PLAYER_COLOURS.map((c) => c.id).find((id) => !taken.some((p) => p.colour === id)) ?? PLAYER_COLOURS[0]!.id;
  return { name, icon, colour } as PlayerProfile;
}

/**
 * Moves the room to another game while everyone stays in it. People keep
 * their order, name, icon and colour; seats left open by people who never
 * joined are dropped; computers fill up to the new game's minimum.
 */
function switchConfig(room: RoomRecord, raw: unknown): { config: RoomConfig; members: RoomMember[] } {
  const c = (raw ?? {}) as Partial<RoomConfig> & { computerLevel?: unknown };
  if (typeof c.game !== 'string' || !isOnlineGame(c.game)) fail('That game cannot be played online.');
  const game = ONLINE_GAMES[c.game as OnlineGameId];
  const people = playersOf(room.members).sort((a, b) => a.seat - b.seat);
  if (people.length > game.rules.maxPlayers) fail(`That game is for up to ${game.rules.maxPlayers} players.`);
  // People-only at setup (catalog) stays people-only here: no computers fill in.
  const catalogGame = gameById(c.game as string);
  const humansOnly = game.humansOnly || catalogGame?.humansOnly;
  if (c.computerLevel !== undefined && !isAiLevel(c.computerLevel)) fail('Unknown computer difficulty.');
  const level = !catalogGame?.chanceOnly && isAiLevel(c.computerLevel) ? c.computerLevel : 'simple';
  if (humansOnly && people.length < game.rules.minPlayers) fail(`That game needs at least ${game.rules.minPlayers} people.`);
  const profiles: PlayerProfile[] = people.map((m) => ({ ...room.config.profiles[m.seat]!, name: m.name }));
  const seats: RoomConfig['seats'] = people.map(() => 'remote');
  while (seats.length < game.rules.minPlayers) {
    profiles.push(freshProfile(profiles, `Computer ${seats.length + 1 - people.length}`));
    seats.push(level);
  }
  const config = cleanConfig({ game: c.game, profiles, seats, timerOn: typeof c.timerOn === 'boolean' ? c.timerOn : room.config.timerOn, variant: c.variant, settings: c.settings });
  // Table screens stay for games with a shared table; otherwise they leave the room.
  const tables = game.tableView ? tablesOf(room.members) : [];
  return { config, members: [...people.map((m, i) => ({ ...m, seat: i })), ...tables] };
}

/** The room's game (never called for an open room: it has no session and cannot start). */
const gameOf = (room: RoomRecord) => (isOpenRoom(room.config) ? fail('Pick a game first.') : ONLINE_GAMES[room.config.game as OnlineGameId]);
/** People a room can seat: the game's limit, or the biggest group any game takes while no game is picked. */
const maxPeople = (room: RoomRecord) => (isOpenRoom(room.config) ? OPEN_ROOM_MAX : gameOf(room).rules.maxPlayers);

/** Seated players (table screens and spectators are members too, but never play). */
const playersOf = <M extends Member>(members: M[]) => members.filter((m) => !isTableSeat(m.seat));
const tablesOf = <M extends Member>(members: M[]) => members.filter((m) => isTableSeat(m.seat));

function controllers(config: RoomConfig): SeatController[] {
  return config.seats.map((s) => (s === 'remote' ? { kind: 'human' } : { kind: 'computer', level: s }));
}

/** Words the host's phone saw lately (Sketch It), kept short and plain. */
function cleanRecent(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((w): w is string => typeof w === 'string' && w.length > 0 && w.length <= 40).slice(-400);
}

/** Adds a phone's recent words to the room's own history, without repeats; the room's newest stay last. */
function withRecent(history: readonly string[] | undefined, recent: readonly string[]): string[] | undefined {
  if (!recent.length) return history ? [...history] : undefined;
  const own = new Set(history ?? []);
  return [...recent.filter((w) => !own.has(w)), ...(history ?? [])].slice(-600);
}

function sketchHistory(room: RoomRecord): string[] | undefined {
  if (room.config.game === 'sketch' && room.session) {
    return issuedPrompts(room.session.game as SketchRoomState);
  }
  return room.sketchPromptHistory;
}

function lowBatteryHistory(room: RoomRecord): string[] {
  const used = room.config.game === 'lowbattery' ? (room.session?.game as LbRoomState | undefined)?.g.used ?? [] : [];
  const recent = new Set(used);
  return [...(room.lowBatteryHistory ?? []).filter((id) => !recent.has(id)), ...recent];
}


/** A seat's view of the room. The only path by which game data leaves the server. */
export function viewFor(room: RoomRecord, seat: Seat, now: number): SeatView {
  const over = room.phase === 'over';
  // An open room has no game and so no session.
  const s = isOpenRoom(room.config) ? null : room.session;
  const game = s ? ONLINE_GAMES[room.config.game as OnlineGameId] : null;
  const turnSeat = s && game && s.status.kind === 'playing' ? game.rules.currentSeat(s.game) : null;
  const computerDelay = s && game && turnSeat !== null && s.seats[turnSeat]?.kind === 'computer' ? game.rules.computerDelayMs?.(s.game) : undefined;
  return {
    code: room.code,
    seat,
    version: room.version,
    phase: room.phase,
    config: room.config,
    members: room.members.map(({ userId, seat: s, name, playerId, ready }) => ({ userId, seat: s, name, ...(playerId ? { stats: true } : {}), ...(ready ? { ready: true } : {}) })),
    host: room.host,
    // A table screen is nobody's seat: every secret stays hidden.
    game: s && game ? game.redact(s.game, isTableSeat(seat) ? null : seat, over) : null,
    status: s ? s.status : { kind: 'playing' },
    turnSeat,
    ...(computerDelay === undefined ? {} : { computerAt: room.updatedAt + computerDelay }),
    deadline: room.paused ? null : s ? s.timer.deadline : null,
    resumeAt: room.resumeAt,
    lastEvents: s ? s.lastEvents : [],
    eventSeq: room.eventSeq ?? 0,
    lock: room.lock ? { hash: room.lock.hash, secret: over ? room.lock.secret : null, map: over ? room.lock.map : null } : null,
    serverNow: now,
    ...(room.departed?.length ? { departed: room.departed } : {}),
    ...(room.pauseBanks?.length ? { pauseBanks: room.pauseBanks } : {}),
    ...(room.paused ? { paused: room.paused } : { paused: null }),
    ...(room.forfeitedSeat !== undefined && room.forfeitedSeat !== null ? { forfeitedSeat: room.forfeitedSeat } : {}),
  };
}

function allViews(room: RoomRecord, now: number) {
  const seats = [...room.config.seats.map((_, seat) => seat), ...tablesOf(room.members).map((m) => m.seat)];
  return seats.map((seat) => ({ seat, view: viewFor(room, seat, now) }));
}

export function createRoomService(store: RoomStore, deps: RoomDeps = { now: Date.now, rng: cryptoRng() }, stats?: StatsService) {
  /** Saves each locked-in person's result when a game has just ended. Never blocks the game. */
  async function recordEnd(before: RoomRecord, after: RoomRecord) {
    if (!stats || before.phase !== 'playing' || after.phase !== 'over' || !after.session) return;
    const result = outcomes(after.session.status, playersOf(after.members).map((m) => m.seat));
    const rows: ResultRow[] = playersOf(after.members).flatMap((m) =>
      m.playerId && result.has(m.seat) ? [{ playerId: m.playerId, game: after.config.game, outcome: result.get(m.seat)!, roomCode: after.code, roomVersion: after.version }] : [],
    );
    try {
      await stats.record(rows);
    } catch (e) {
      console.error('stats record failed', e);
    }
  }

  const newCode = () => Array.from({ length: 5 }, () => CODE_ALPHABET[Math.floor(deps.rng() * CODE_ALPHABET.length)]).join('');

  async function load(code: unknown): Promise<RoomRecord> {
    if (typeof code !== 'string' || !CODE_RE.test(code.toUpperCase())) fail('Room codes are 5 letters or numbers.');
    const room = await store.load((code as string).toUpperCase());
    return room ?? fail('No room with that code. Check the code and try again.');
  }

  const memberOf = (room: RoomRecord, userId: string) => room.members.find((m) => m.userId === userId);

  /** Load, change, save; retried if another request saved in between. */
  async function mutate(code: unknown, userId: string, change: (room: RoomRecord, now: number) => RoomRecord | null | Promise<RoomRecord | null>) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const room = await load(code);
      const now = deps.now();
      const next = await change(room, now);
      if (!next) return respond(room, userId, now);
      const eventSeq = (room.eventSeq ?? 0) + (next.session?.lastEvents !== room.session?.lastEvents ? 1 : 0);
      const saved: RoomRecord = { ...next, eventSeq, version: room.version + 1, updatedAt: now };
      if (await store.save(saved, room.version, allViews(saved, now))) {
        await recordEnd(room, saved);
        return respond(saved, userId, now);
      }
    }
    return fail('The room is busy. Try again.');
  }

  function respond(room: RoomRecord, userId: string, now: number): RoomResponse {
    const me = memberOf(room, userId) ?? fail('You are not in this room.');
    return { ok: true, view: viewFor(room, me.seat, now) };
  }

  /** Applies a finished session step: game-over phase and pauses after tricks/hands. */
  function advance(room: RoomRecord, session: SessionState<unknown>, now: number): RoomRecord {
    const game = gameOf(room);
    const pause = game.pauseAfter?.(session.lastEvents) ?? 0;
    const timer = pause && session.timer.deadline !== null ? { ...session.timer, deadline: session.timer.deadline + pause } : session.timer;
    return {
      ...room,
      session: { ...session, timer },
      phase: session.status.kind === 'playing' ? 'playing' : 'over',
      resumeAt: pause ? now + pause : now,
    };
  }

  /**
   * If the running clock has already run out, apply that timeout now. Any action that would
   * otherwise be accepted after expiry (a pause, a late move) settles the clock first, so the
   * result the clock earned cannot be reversed by what came after it.
   */
  function settleExpiredClock(room: RoomRecord, now: number): RoomRecord | null {
    if (room.phase !== 'playing' || !room.session || room.paused || now < room.resumeAt) return null;
    const ticked = tick(gameOf(room).rules, room.session, now);
    return ticked === room.session ? null : advance(room, ticked, now);
  }

  /** If a player's 3-minute pause allotment expired, they forfeit the match immediately. */
  function settleExpiredPause(room: RoomRecord, now: number): RoomRecord | null {
    if (room.phase !== 'playing' || !room.session || !room.paused || now < room.paused.expiresAt) return null;
    const seat = room.paused.seat;
    const banks = (room.pauseBanks ?? room.config.seats.map((s) => (s === 'remote' ? PAUSE_BANK_MS : 0))).slice();
    banks[seat] = 0;
    const winners = room.config.seats.map((_, i) => i).filter((i) => i !== seat);
    const status = { kind: 'won' as const, winners };
    const session: SessionState<unknown> = {
      ...room.session,
      status,
      timer: { ...room.session.timer, deadline: null },
      lastEvents: [{ kind: 'forfeit', seat, name: room.paused.name }, { kind: 'win', winners }],
    };
    return {
      ...room,
      session,
      phase: 'over',
      pauseBanks: banks,
      paused: null,
      pausedDeadlineLeft: null,
      forfeitedSeat: seat,
      resumeAt: now,
    };
  }

  /** `built` is a config the server made itself (an open room); anything from a browser goes through cleanConfig. */
  async function create(userId: string, rawConfig: unknown, rawName: unknown, built?: RoomConfig, recent: string[] = []): Promise<RoomResponse> {
    const config = built ?? cleanConfig(rawConfig);
    const name = cleanName(rawName);
    const seat = config.seats.indexOf('remote');
    config.profiles[seat] = { ...config.profiles[seat]!, name };
    for (let attempt = 0; attempt < 6; attempt++) {
      const now = deps.now();
      const room: RoomRecord = {
        code: newCode(),
        host: userId,
        config,
        phase: 'lobby',
        version: 1,
        members: [{ userId, seat, name, playerId: (await stats?.linked(userId, name)) ?? null }],
        session: null,
        lock: null,
        resumeAt: now,
        updatedAt: now,
        ...(config.game === 'sketch' && recent.length ? { sketchPromptHistory: withRecent(undefined, recent) } : {}),
      };
      if (await store.save(room, null, allViews(room, now))) return respond(room, userId, now);
    }
    return fail('Could not make a room code. Try again.');
  }

  async function handle(userId: string, req: RoomRequest): Promise<RoomResponse> {
    try {
      switch (req?.action) {
        case 'create':
          return await create(userId, req.config, req.name, undefined, cleanRecent(req.recent));

        case 'open': {
          const name = cleanName(req.name);
          const host: RoomConfig = { game: OPEN_ROOM, seats: ['remote'], profiles: [freshProfile([], name)], timerOn: true };
          return await create(userId, null, name, host);
        }

        case 'view': {
          const room = await load(req.code);
          return respond(room, userId, deps.now());
        }

        case 'join': {
          const name = cleanName(req.name);
          const playerId = (await stats?.linked(userId, name)) ?? null;
          return await mutate(req.code, userId, (room) => {
            const me = memberOf(room, userId);
            // Rejoining (reconnect, new tab): same seat, nothing to change.
            if (me) return null;
            if (room.phase !== 'lobby') fail('This game has already started. You can join when they are back in the room lobby.');
            const taken = new Set(room.members.map((m) => m.seat));
            let seats = room.config.seats;
            let profiles = room.config.profiles;
            let seat = seats.findIndex((s, i) => s === 'remote' && !taken.has(i));
            // No open seat: a person takes a computer's place, or a seat is added if the game allows.
            if (seat < 0) seat = seats.findIndex((s) => s !== 'remote');
            if (seat >= 0) seats = seats.map((s, i) => (i === seat ? 'remote' : s));
            else if (seats.length < maxPeople(room)) {
              seat = seats.length;
              seats = [...seats, 'remote'];
              profiles = [...profiles, freshProfile(profiles, name)];
            } else fail('This room is full.');
            profiles = profiles.map((p, i) => (i === seat ? { ...p, name } : p));
            return { ...room, config: { ...room.config, seats, profiles }, members: [...room.members, { userId, seat, name, playerId }] };
          });
        }

        case 'watch': {
          const name = cleanName(req.name);
          return await mutate(req.code, userId, (room) => {
            const me = memberOf(room, userId);
            // Reconnect: same seat, table or player.
            if (me) return null;
            // An open room may become Spades; picking a game without a table later sends table screens away.
            if (!isOpenRoom(room.config) && !gameOf(room).tableView) fail('This game has no table screen. Join as a player instead.');
            const taken = new Set(room.members.map((m) => m.seat));
            const seat = Array.from({ length: MAX_TABLE_SCREENS }, (_, i) => TABLE_SEAT + i).find((x) => !taken.has(x));
            if (seat === undefined) fail('This room already has the most table screens it can take.');
            // Table screens keep no stats, so no saved-player link.
            return { ...room, members: [...room.members, { userId, seat: seat!, name, playerId: null }] };
          });
        }

        case 'identity':
          return await mutate(req.code, userId, (room) => {
            const me = memberOf(room, userId) ?? fail('You are not in this room.');
            if (isTableSeat(me.seat)) fail('Join as a player to choose a token.');
            if (room.phase !== 'lobby') fail('Go back to the room lobby to change your token.');
            const { icon, colour } = req;
            if (!isPlayerIcon(icon) || !PLAYER_COLOURS.some((c) => c.id === colour)) fail('Choose an available token and colour.');
            const current = room.config.profiles[me.seat]!;
            if (current.icon === icon && current.colour === colour) return null;
            if (current.colour !== colour && room.config.profiles.some((p, seat) => seat !== me.seat && p.colour === colour)) {
              fail('That colour is already in use. Pick another.');
            }
            const profiles = room.config.profiles.map((p, seat) => seat === me.seat ? { ...p, icon, colour } : p);
            return { ...room, config: { ...room.config, profiles } };
          });

        case 'ready':
          return await mutate(req.code, userId, (room) => {
            const me = memberOf(room, userId) ?? fail('You are not in this room.');
            if (isTableSeat(me.seat)) fail('Join as a player to ready up.');
            if (room.phase !== 'lobby') fail('The game has already started.');
            const nextReady = typeof req.ready === 'boolean' ? req.ready : !me.ready;
            if (Boolean(me.ready) === nextReady) return null;
            return {
              ...room,
              members: room.members.map((m) => (m.userId === userId ? { ...m, ready: nextReady } : m)),
            };
          });

        case 'leave': {
          for (let attempt = 0; attempt < 4; attempt++) {
            const room = await load(req.code);
            const now = deps.now();
            const me = memberOf(room, userId);
            // Already gone (a second tap, or a reload after leaving): nothing to do.
            if (!me) return { ok: true, view: viewFor(room, -1, now) };
            const departed = [...(room.departed ?? []), { name: me.name, at: now }].slice(-3);
            let next: RoomRecord;
            if (isTableSeat(me.seat)) {
              next = { ...room, members: room.members.filter((m) => m.userId !== userId), departed };
            } else {
              // The seat goes and everyone after it moves up one, so nobody waits on an empty chair.
              const seats = room.config.seats.filter((_, i) => i !== me.seat);
              const profiles = room.config.profiles.filter((_, i) => i !== me.seat);
              const members = room.members
                .filter((m) => m.userId !== userId)
                .map((m) => (!isTableSeat(m.seat) && m.seat > me.seat ? { ...m, seat: m.seat - 1, ready: false } : { ...m, ready: false }));
              // A game can't carry on with a player missing: everyone goes back to the room together.
              const midGame = room.phase !== 'lobby';
              next = {
                ...room,
                config: { ...room.config, seats: seats.length ? seats : room.config.seats.slice(0, 1), profiles: profiles.length ? profiles : room.config.profiles.slice(0, 1) },
                members,
                departed,
                paused: null,
                pausedDeadlineLeft: null,
                pauseBanks: undefined,
                forfeitedSeat: null,
                ...(midGame ? { sketchPromptHistory: sketchHistory(room), lowBatteryHistory: lowBatteryHistory(room), phase: 'lobby' as const, session: null, lock: null, resumeAt: now } : {}),
              };
            }
            // Re-seat the game for who's left: computers fill up to its minimum, or back to picking a game.
            if (!isTableSeat(me.seat) && !isOpenRoom(next.config)) {
              const computer = room.config.seats.find((s) => s !== 'remote');
              try {
                next = { ...next, ...switchConfig(next, { ...next.config, computerLevel: computer }) };
              } catch {
                const people = playersOf(next.members).sort((a, b) => a.seat - b.seat);
                next = {
                  ...next,
                  config: { ...next.config, game: OPEN_ROOM, seats: people.map(() => 'remote'), profiles: people.map((m) => next.config.profiles[m.seat]!) },
                  members: [...people.map((m, i) => ({ ...m, seat: i, ready: false })), ...tablesOf(next.members)],
                };
              }
            }
            // The host's job passes to the next player in the room.
            if (room.host === userId) {
              const heir = playersOf(next.members).sort((a, b) => a.seat - b.seat)[0] ?? next.members[0];
              if (heir) next = { ...next, host: heir.userId };
            }
            const eventSeq = (room.eventSeq ?? 0) + (next.session?.lastEvents !== room.session?.lastEvents ? 1 : 0);
            const saved: RoomRecord = { ...next, eventSeq, version: room.version + 1, updatedAt: now };
            if (await store.save(saved, room.version, allViews(saved, now))) return { ok: true, view: viewFor(saved, -1, now) };
          }
          return fail('The room is busy. Try again.');
        }

        case 'start':
          return await mutate(req.code, userId, async (room, now) => {
            memberOf(room, userId) ?? fail('You are not in this room.');
            // A second Start (a double tap) just gets the running game.
            if (room.phase === 'playing') return null;
            if (userId !== room.host) fail('Only the host can start the game.');
            if (isOpenRoom(room.config)) fail('Pick a game first.');
            const seatedPeople = playersOf(room.members);
            const remote = room.config.seats.filter((s) => s === 'remote').length;
            if (seatedPeople.length < remote) fail('Waiting for everyone to join.');
            if (room.phase === 'lobby' && !seatedPeople.every((m) => m.ready)) {
              fail('Everyone in the lobby must hit Ready before starting.');
            }
            const game = gameOf(room);
            const timer = createTimer(room.config.timerOn, game.turnSeconds * 1000);
            const lowBatterySeen = lowBatteryHistory(room);
            let options = game.options(room.config);
            if (room.config.game === 'sketch') options = sketchRoomOptions(room.config.variant, sketchHistory(room), room.config.settings?.rounds);
            if (room.config.game === 'chess' && isChessState(room.session?.game)) options = { ...(options as object), previous: carryOver(room.session!.game, room.session!.status) };
            if (room.config.game === 'lowbattery') options = { ...(options as object), seen: lowBatterySeen };
            const session = startSession(game.rules, controllers(room.config), options, timer, deps.rng, now);
            const map = game.hiddenMap?.(session.game) ?? [];
            let lock: RoomRecord['lock'] = null;
            if (map.length) {
              const secret = generateSecret();
              lock = { hash: (await commit({ cells: map }, secret)).hash, secret, map: [...map].sort((a, b) => a - b) };
            }
            const humanCount = room.config.seats.filter((s) => s === 'remote').length;
            const pauseBanks = humanCount >= 2 ? room.config.seats.map((s) => (s === 'remote' ? PAUSE_BANK_MS : 0)) : undefined;
            return {
              ...room,
              session,
              lock,
              phase: 'playing',
              resumeAt: now,
              lowBatteryHistory: lowBatterySeen,
              pauseBanks,
              paused: null,
              pausedDeadlineLeft: null,
              forfeitedSeat: null,
            };
          });

        case 'pause':
          return await mutate(req.code, userId, (room, now) => {
            const me = memberOf(room, userId) ?? fail('You are not in this room.');
            if (isTableSeat(me.seat)) fail('Join as a player to pause.');
            const curSession = room.session;
            if (room.phase !== 'playing' || !curSession) return fail('The game is not running.');
            const humanCount = room.config.seats.filter((s) => s === 'remote').length;
            if (humanCount < 2) fail('Pause allotment is for live human-to-human games.');
            const expired = settleExpiredPause(room, now);
            if (expired) return expired;
            if (room.paused) fail(`${room.paused.name} already paused the game.`);
            // The clock may already have run out: that result stands, and no pause is taken.
            const flagged = settleExpiredClock(room, now);
            if (flagged) return flagged;
            const banks = room.pauseBanks ?? room.config.seats.map((s) => (s === 'remote' ? PAUSE_BANK_MS : 0));
            const remaining = banks[me.seat] ?? 0;
            if (remaining <= 0) fail('Your 3-minute pause allotment has been used up.');
            const savedDeadlineLeft = curSession.timer.deadline !== null ? Math.max(0, curSession.timer.deadline - now) : null;
            return {
              ...room,
              pauseBanks: banks,
              paused: { seat: me.seat, name: me.name, startedAt: now, expiresAt: now + remaining },
              pausedDeadlineLeft: savedDeadlineLeft,
            };
          });

        case 'resume':
          return await mutate(req.code, userId, (room, now) => {
            const me = memberOf(room, userId) ?? fail('You are not in this room.');
            const curSession = room.session;
            if (room.phase !== 'playing' || !curSession || !room.paused) return null;
            const expired = settleExpiredPause(room, now);
            if (expired) return expired;
            if (room.paused.seat !== me.seat) fail(`Only ${room.paused.name} can resume while their pause is active.`);
            const elapsed = Math.max(0, now - room.paused.startedAt);
            const banks = (room.pauseBanks ?? room.config.seats.map((s) => (s === 'remote' ? PAUSE_BANK_MS : 0))).slice();
            banks[me.seat] = Math.max(0, (banks[me.seat] ?? 0) - elapsed);
            const rules = gameOf(room).rules;
            // A game that derives its deadline from its own clock (Chess) gets that clock moved on
            // together with the session deadline, so the next move cannot bring back the old one.
            const shifted = rules.shiftClock ? rules.shiftClock(curSession.game, elapsed) : curSession.game;
            const deadline = rules.shiftClock && rules.nextDeadline
              ? rules.nextDeadline(shifted)
              : room.pausedDeadlineLeft !== null && room.pausedDeadlineLeft !== undefined ? now + room.pausedDeadlineLeft : curSession.timer.deadline;
            return {
              ...room,
              session: { ...curSession, game: shifted, timer: { ...curSession.timer, deadline } },
              pauseBanks: banks,
              paused: null,
              pausedDeadlineLeft: null,
              resumeAt: now,
            };
          });

        case 'lockin': {
          if (!stats) fail('Saved stats are not set up yet.');
          const room = await load(req.code);
          const me = memberOf(room, userId) ?? fail('You are not in this room.');
          if (isTableSeat(me.seat)) fail('Table screens do not keep stats.');
          const pin = typeof req.pin === 'string' ? req.pin : '';
          let locked: Awaited<ReturnType<StatsService['lockIn']>>;
          try {
            locked = await stats!.lockIn(userId, me.name, pin);
          } catch (e) {
            if (e instanceof StatsError) throw e;
            console.error('stats lock-in failed', e);
            return fail('Saved stats are not switched on yet. Try again later.');
          }
          const r = await mutate(req.code, userId, (cur) => ({
            ...cur,
            members: cur.members.map((m) => (m.userId === userId ? { ...m, playerId: locked.playerId } : m)),
          }));
          const notice = locked.created
            ? `${locked.name} is locked in. Your stats start now, with this game.`
            : `Welcome back, ${locked.name}. Your record carries on from here.`;
          return r.ok ? { ...r, notice } : r;
        }

        case 'lobby':
          return await mutate(req.code, userId, (room, now) => {
            memberOf(room, userId) ?? fail('You are not in this room.');
            if (room.phase === 'lobby') return null;
            return {
              ...room,
              members: room.members.map((m) => ({ ...m, ready: false })),
              sketchPromptHistory: sketchHistory(room),
              lowBatteryHistory: lowBatteryHistory(room),
              phase: 'lobby',
              session: null,
              lock: null,
              paused: null,
              pausedDeadlineLeft: null,
              pauseBanks: undefined,
              forfeitedSeat: null,
              resumeAt: now,
            };
          });

        case 'switch':
          return await mutate(req.code, userId, (room) => {
            const me = memberOf(room, userId) ?? fail('You are not in this room.');
            if (isTableSeat(me.seat)) fail('Pick the game on a player’s phone.');
            if (room.phase !== 'lobby') fail('Go back to the room lobby first.');
            if (userId !== room.host) fail('Only the host can pick the game.');
            const recent = req.config?.game === 'sketch' ? cleanRecent(req.recent) : [];
            const switched = switchConfig(room, req.config);
            return {
              ...room,
              ...switched,
              members: switched.members.map((m) => ({ ...m, ready: false })),
              ...(recent.length ? { sketchPromptHistory: withRecent(sketchHistory(room), recent) } : {}),
            };
          });

        case 'move': {
          if (JSON.stringify(req.move ?? null).length > MAX_MOVE_BYTES) fail('Move too large.');
          return await mutate(req.code, userId, (room, now) => {
            const me = memberOf(room, userId) ?? fail('You are not in this room.');
            if (isTableSeat(me.seat)) fail('The table screen shows the game; moves are made on players’ phones.');
            if (room.phase !== 'playing' || !room.session) fail('The game is not running.');
            const expired = settleExpiredPause(room, now);
            if (expired) return expired;
            if (room.paused) fail(`${room.paused.name} paused the game.`);
            // A move that arrives after the clock ran out is too late: the timeout is applied instead.
            const flagged = settleExpiredClock(room, now);
            if (flagged) return flagged;
            const game = gameOf(room);
            // Games where several people act at once accept moves on any version; the rules check them.
            const kitchenCheckers = game.rules.id === 'checkers' && room.config.variant === 'kitchen';
            if ((!game.concurrent || kitchenCheckers) && req.version !== room.version) fail('stale');
            if (game.rules.id === 'ludi' && now < room.resumeAt) fail('Wait for the piece to land.');
            if (!mayMove(game.rules, room.session!.game, me.seat)) fail('It is not your turn.');
            let session: SessionState<unknown>;
            try {
              session = playMove(game.rules, room.session!, me.seat, req.move, deps.rng, now);
            } catch {
              return fail('That move is not allowed.');
            }
            return advance(room, session, now);
          });
        }

        case 'tick':
          return await mutate(req.code, userId, (room, now) => {
            memberOf(room, userId) ?? fail('You are not in this room.');
            if (room.phase !== 'playing' || !room.session) return null;
            const expired = settleExpiredPause(room, now);
            if (expired) return expired;
            if (room.paused || now < room.resumeAt) return null;
            const game = gameOf(room);
            const session = tick(game.rules, room.session, now);
            return session === room.session ? null : advance(room, session, now);
          });

        case 'step':
          return await mutate(req.code, userId, (room, now) => {
            memberOf(room, userId) ?? fail('You are not in this room.');
            if (room.phase !== 'playing' || !room.session) return null;
            const expired = settleExpiredPause(room, now);
            if (expired) return expired;
            if (room.paused) return null;
            const game = gameOf(room);
            const delay = game.rules.computerDelayMs?.(room.session.game) ?? COMPUTER_DELAY_MS;
            if (now < room.resumeAt || now < room.updatedAt + delay) return null;
            // A queued computer move must not play after the deadline: the timeout comes first.
            const flagged = settleExpiredClock(room, now);
            if (flagged) return flagged;
            const session = playComputerTurn(game.rules, room.session, deps.rng, now);
            return session === room.session ? null : advance(room, session, now);
          });

        default:
          return fail('Unknown request.');
      }
    } catch (e) {
      if (e instanceof RoomError || e instanceof StatsError) return { ok: false, error: e.message };
      throw e;
    }
  }

  async function table(): Promise<StatsResponse> {
    if (!stats) return { ok: false, error: 'Saved stats are not set up yet.' };
    try {
      return { ok: true, players: await stats.table() };
    } catch (e) {
      console.error('stats read failed', e);
      return { ok: false, error: 'Could not load the stats. Try again.' };
    }
  }

  return { handle, table };
}

/** In-memory store for tests and local development. */
export function memoryStore(): RoomStore & { rooms: Map<string, RoomRecord>; views: Map<string, SeatView> } {
  const rooms = new Map<string, RoomRecord>();
  const views = new Map<string, SeatView>();
  const copy = <T>(x: T): T => structuredClone(x);
  return {
    rooms,
    views,
    async load(code) {
      const r = rooms.get(code);
      return r ? copy(r) : null;
    },
    async save(room, expected, seatViews) {
      const cur = rooms.get(room.code);
      if (expected === null ? cur : cur?.version !== expected) return false;
      // Round-trip through JSON, as the database does.
      rooms.set(room.code, JSON.parse(JSON.stringify(room)));
      for (const v of seatViews) views.set(`${room.code}:${v.seat}`, JSON.parse(JSON.stringify(v.view)));
      return true;
    },
  };
}

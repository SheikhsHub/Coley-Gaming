import type { GameRules, GameStatus, Rng } from '../../engine/types';
import { DASH_SIZE, dashPuzzle } from './dashPuzzles';
import { shifted, start, status, takeTurn, type Counts, type Slide, type TableState } from './rules';

export const DASH_DURATION_MS = 60_000;
export const DASH_ROOM_COUNTDOWN_MS = 6_000;

export interface DashPlay {
  sequence: number;
  startsAt: number;
  slide: Slide;
}

export interface DashFeedback {
  seconds: number;
  longest: number;
  tiles: number;
  served: boolean;
}

interface DashStanding {
  deadline: number;
  finished: boolean;
  tables: number;
  points: number;
  streak: number;
  bestStreak: number;
}

export interface DashPlayer extends DashStanding {
  table: TableState;
  goals: Counts[];
  sequence: number;
  last?: DashFeedback;
}

export interface DashRace {
  seed: number;
  startsAt: number;
  players: DashPlayer[];
}

export interface DashView {
  startsAt: number;
  player: DashPlayer | null;
  standings: DashStanding[];
}

export function createDash(players: number, seed: number, startsAt: number): DashRace {
  const table = start(dashPuzzle(seed, 0));
  return {
    seed,
    startsAt,
    players: Array.from({ length: players }, () => ({
      table,
      goals: table.needs,
      sequence: 0,
      deadline: startsAt + DASH_DURATION_MS,
      finished: false,
      tables: 0,
      points: 0,
      streak: 0,
      bestStreak: 0,
    })),
  };
}

export function dashBonus(longest: number): number {
  return longest >= 6 ? 30 : longest === 5 ? 15 : longest === 4 ? 10 : 0;
}

export function dashStatus(race: DashRace): GameStatus {
  if (race.players.some((player) => !player.finished)) return { kind: 'playing' };
  const best = [...race.players].sort(compareDash)[0]!;
  return {
    kind: 'won',
    winners: race.players.flatMap((player, seat) => compareDash(player, best) === 0 ? [seat] : []),
  };
}

function compareDash(a: DashStanding, b: DashStanding): number {
  return b.tables - a.tables || b.points - a.points;
}

export function dashView(race: DashRace, seat: number | null): DashView {
  return {
    startsAt: race.startsAt,
    player: seat === null ? null : race.players[seat] ?? null,
    standings: race.players.map(({ deadline, finished, tables, points, streak, bestStreak }) =>
      ({ deadline, finished, tables, points, streak, bestStreak })),
  };
}

export function expireDash(race: DashRace, now: number): DashRace {
  return {
    ...race,
    players: race.players.map((player) =>
      !player.finished && now >= player.deadline ? { ...player, finished: true } : player),
  };
}

function validSlide(slide: Slide | undefined): slide is Slide {
  return !!slide && (slide.axis === 'row' || slide.axis === 'column') &&
    Number.isInteger(slide.line) && slide.line >= 0 && slide.line < DASH_SIZE &&
    (slide.delta === 1 || slide.delta === -1);
}

export function changesDashBoard(board: TableState['board'], slide: Slide): boolean {
  return shifted(board, slide).some((item, index) => item !== board[index]);
}

export function playDash(race: DashRace, seat: number, move: DashPlay, now: number): DashRace | null {
  const player = race.players[seat];
  if (!player || player.finished || now < race.startsAt || now >= player.deadline ||
      move?.startsAt !== race.startsAt || move.sequence !== player.sequence || !validSlide(move.slide)) return null;

  const turn = takeTurn(player.table, move.slide, { unlimited: true });
  if (!turn) return null;

  const longest = Math.max(0, ...turn.cascades.map((step) => step.longest));
  // Only the longest run on this slide pays, even if two lines intersect or a cascade follows.
  const seconds = dashBonus(longest);
  const tiles = turn.cascades.reduce((sum, step) => sum + step.matched.length, 0);
  const served = status(turn.next) === 'won';
  const tables = player.tables + Number(served);
  const streak = tiles ? player.streak + 1 : 0;
  const table = served ? start(dashPuzzle(race.seed, tables)) : turn.next;
  const next: DashPlayer = {
    ...player,
    table,
    goals: served ? table.needs : player.goals,
    tables,
    points: player.points + tiles * 10 + (served ? 100 : 0),
    streak,
    bestStreak: Math.max(streak, player.bestStreak),
    deadline: player.deadline + seconds * 1000,
    sequence: player.sequence + 1,
    last: { longest, seconds, tiles, served },
  };
  const updated = expireDash(race, now);
  return { ...updated, players: updated.players.map((entry, i) => i === seat ? next : entry) };
}

/** The existing room timer nudges at the next player's deadline, then switches to the next one. */
function nextSeat(race: DashRace): number | null {
  return race.players.reduce<number | null>((earliest, player, seat) =>
    !player.finished && (earliest === null || player.deadline < race.players[earliest]!.deadline)
      ? seat : earliest, null);
}

export const dashRoomRules: GameRules<DashRace, DashPlay> = {
  id: 'settable',
  minPlayers: 2,
  maxPlayers: 4,
  setup: (count, _options, rng: Rng, now = 0) =>
    createDash(count, Math.floor(rng() * 2 ** 32), now + DASH_ROOM_COUNTDOWN_MS),
  status: dashStatus,
  currentSeat: nextSeat,
  nextDeadline: (race) => {
    const seat = nextSeat(race);
    return seat === null ? null : race.players[seat]!.deadline;
  },
  canMove: (race, seat) => !!race.players[seat] && !race.players[seat]!.finished,
  legalMoves: (race, seat) => {
    const player = race.players[seat];
    if (!player || player.finished) return [];
    const slides: Slide[] = [];
    for (const axis of ['row', 'column'] as const) {
      for (let line = 0; line < DASH_SIZE; line++) {
        for (const delta of [-1, 1] as const) slides.push({ axis, line, delta });
      }
    }
    return slides.filter((slide) => changesDashBoard(player.table.board, slide))
      .map((slide) => ({ sequence: player.sequence, startsAt: race.startsAt, slide }));
  },
  applyMove: (race, seat, move, _rng, ctx) => {
    const next = ctx?.now === undefined ? null : playDash(race, seat, move, ctx.now);
    if (!next) throw new Error('That slide is not available.');
    return { state: next, events: [] };
  },
  onTimeout: (race, seat, now = race.players[seat]!.deadline) =>
    ({ state: expireDash(race, now), events: [] }),
  chooseMove: () => { throw new Error('Dine-In Dash rooms are for people.'); },
};

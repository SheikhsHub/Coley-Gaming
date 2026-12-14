/**
 * Local (one-screen) game session: seats, turn timer, computer turns.
 * Pure data in, data out; React only renders it and feeds it the clock.
 * The remote version will run the same steps on the server.
 */
import type { AiLevel, GameEvent, GameRules, GameStatus, Rng, Seat } from './types';
import { isExpired, startTurn, stopTurn, type TurnTimer } from './timer';

export type SeatController = { kind: 'human' } | { kind: 'computer'; level: AiLevel };

export interface SessionState<S> {
  game: S;
  seats: SeatController[];
  timer: TurnTimer;
  /** Seat the timer is running for; used to tell when the turn changed. */
  timedSeat: Seat | null;
  /** The rules' turnKey when the timer started (games that keep the clock across moves). */
  timedKey?: string;
  status: GameStatus;
  lastEvents: GameEvent[];
}

export function startSession<S, M, O>(
  rules: GameRules<S, M, O>,
  seats: SeatController[],
  options: O,
  timer: TurnTimer,
  rng: Rng,
  now: number,
): SessionState<S> {
  if (seats.length < rules.minPlayers || seats.length > rules.maxPlayers) {
    throw new Error(`${rules.id} needs ${rules.minPlayers}-${rules.maxPlayers} players`);
  }
  const game = rules.setup(seats.length, options, rng, now);
  return resync(rules, { game, seats, timer, timedSeat: null, status: rules.status(game), lastEvents: [] }, now);
}

/** Restart or stop the timer whenever the seat to move changes. */
function resync<S, M, O>(rules: GameRules<S, M, O>, s: SessionState<S>, now: number): SessionState<S> {
  const status = rules.status(s.game);
  const seat = status.kind === 'playing' ? rules.currentSeat(s.game) : null;
  if (seat === null) return { ...s, status, timedSeat: null, timedKey: undefined, timer: stopTurn(s.timer) };
  if (rules.nextDeadline) {
    return { ...s, status, timedSeat: seat, timer: { ...s.timer, enabled: true, deadline: rules.nextDeadline(s.game) } };
  }
  const key = rules.turnKey?.(s.game);
  // Same turn still running (e.g. a stroke or a guess mid-round): keep the clock.
  if (key !== undefined && key === s.timedKey && seat === s.timedSeat && s.timer.deadline !== null) return { ...s, status };
  // Games with a staged computer reaction can keep a clock running for human responses.
  const timed = s.seats[seat]?.kind === 'human' || rules.computerDelayMs !== undefined;
  const bank = rules.turnMs?.(s.game);
  const clock = bank === undefined ? s.timer : { ...s.timer, enabled: true, durationMs: Math.max(0, bank) };
  const timer = timed ? startTurn(clock, now) : stopTurn(clock);
  return { ...s, status, timedSeat: seat, timedKey: key, timer };
}

export function playMove<S, M, O>(
  rules: GameRules<S, M, O>,
  s: SessionState<S>,
  seat: Seat,
  move: M,
  rng: Rng,
  now: number,
): SessionState<S> {
  if (s.status.kind !== 'playing') throw new Error('game is over');
  if (!mayMove(rules, s.game, seat)) throw new Error(`not seat ${seat}'s turn`);
  const remainingMs = s.timedSeat === seat && s.timer.deadline !== null ? Math.max(0, s.timer.deadline - now) : undefined;
  const t = rules.applyMove(s.game, seat, move, rng, { remainingMs, now });
  return resync(rules, { ...s, game: t.state, lastEvents: t.events }, now);
}

/** True if `seat` may move now: the current seat, or anyone the rules allow. */
export function mayMove<S, M, O>(rules: GameRules<S, M, O>, game: S, seat: Seat): boolean {
  return rules.canMove ? rules.canMove(game, seat) : rules.currentSeat(game) === seat;
}

/** Applies a timeout if the running turn has expired; otherwise returns `s` unchanged. */
export function tick<S, M, O>(rules: GameRules<S, M, O>, s: SessionState<S>, now: number): SessionState<S> {
  if (s.status.kind !== 'playing' || s.timedSeat === null || !isExpired(s.timer, now)) return s;
  const seat = s.timedSeat;
  const t = rules.onTimeout(s.game, seat, now);
  const events: GameEvent[] = [{ kind: 'timeout', seat }, ...t.events];
  return resync(rules, { ...s, game: t.state, lastEvents: events }, now);
}

/** Plays one computer turn if a computer seat is to move; otherwise returns `s`. */
export function playComputerTurn<S, M, O>(
  rules: GameRules<S, M, O>,
  s: SessionState<S>,
  rng: Rng,
  now: number,
): SessionState<S> {
  if (s.status.kind !== 'playing') return s;
  const seat = rules.currentSeat(s.game);
  if (seat === null) return s;
  const controller = s.seats[seat];
  if (controller?.kind !== 'computer') return s;
  const move = rules.chooseMove(s.game, seat, controller.level, rng);
  return playMove(rules, s, seat, move, rng, now);
}

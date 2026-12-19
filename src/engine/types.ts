/**
 * Shared contract every game's rules module implements.
 *
 * Rules modules are pure: no React, no DOM, no network. The same module runs
 * for one-screen play, remote play (server side) and the computer opponent.
 */

export type Seat = number;

export const AI_LEVELS = ['simple', 'challenging', 'expert'] as const;
/** The 'simple' key is kept for saved rooms and is presented as Fair. */
export type AiLevel = (typeof AI_LEVELS)[number];

export function isAiLevel(value: unknown): value is AiLevel {
  return AI_LEVELS.some((level) => level === value);
}

/** A random source returning a float in [0, 1). Injected so tests are deterministic. */
export type Rng = () => number;

/** Something worth animating or playing a sound for. */
export interface GameEvent {
  kind: string;
  seat?: Seat;
  [detail: string]: unknown;
}

export type GameStatus =
  | { kind: 'playing' }
  | { kind: 'won'; winners: Seat[] }
  | { kind: 'draw' };

export interface Transition<S> {
  state: S;
  events: GameEvent[];
}

/** What the session knows when a move lands. */
export interface MoveContext {
  /** Time left on the mover's clock, or undefined when their turn is untimed (computer seats). */
  remainingMs?: number;
  /** Timestamp from the session clock, in milliseconds. */
  now?: number;
}

export interface GameRules<S, M, O = Record<string, never>> {
  id: string;
  minPlayers: number;
  maxPlayers: number;

  setup(playerCount: number, options: O, rng: Rng, now?: number): S;

  /** Seat whose turn it is, or null when the game is over. */
  currentSeat(state: S): Seat | null;

  legalMoves(state: S, seat: Seat): M[];

  /** Applies a legal move. Throws on an illegal move. */
  applyMove(state: S, seat: Seat, move: M, rng: Rng, ctx?: MoveContext): Transition<S>;

  /**
   * Called when the turn timer runs out. The brief's default is "the player
   * loses that turn"; a game where skipping is impossible must say what
   * happens instead.
   */
  onTimeout(state: S, seat: Seat, now?: number): Transition<S>;

  status(state: S): GameStatus;

  /**
   * Optional: who may move right now. Defaults to the current seat only. A game
   * where several players act at once (guessers in Sketch It) says so here.
   */
  canMove?(state: S, seat: Seat): boolean;

  /**
   * Optional: the turn timer restarts only when this changes. Without it the
   * timer restarts after every move.
   */
  turnKey?(state: S): string | undefined;

  /**
   * Optional: a chess clock. The length of the turn that is starting, taken
   * from the game's own time bank. When given, the turn is always timed,
   * whatever the timer switch says.
   */
  turnMs?(state: S): number | undefined;

  /** Next absolute expiry when the game owns independent player clocks. */
  nextDeadline?(state: S): number | null;

  /**
   * Optional: move the game's own clock forward by `ms` (a pause that has just
   * ended). Games that derive their deadline from state (nextDeadline) need
   * this, or the next move would recompute the pre-pause deadline.
   */
  shiftClock?(state: S, ms: number): S;

  /** Optional reaction time for a computer seat. */
  computerDelayMs?(state: S): number;

  chooseMove(state: S, seat: Seat, level: AiLevel, rng: Rng): M;
}

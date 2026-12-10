/**
 * Turn timer as plain data. Deadline-based (not a countdown) so it survives
 * re-renders, reconnects and clock-driven tests.
 */

export const DEFAULT_TURN_MS = 15_000;

export interface TurnTimer {
  enabled: boolean;
  durationMs: number;
  /** Epoch ms when the current turn expires; null when no turn is running. */
  deadline: number | null;
}

export function createTimer(enabled: boolean, durationMs = DEFAULT_TURN_MS): TurnTimer {
  return { enabled, durationMs, deadline: null };
}

export function startTurn(timer: TurnTimer, now: number): TurnTimer {
  return { ...timer, deadline: timer.enabled ? now + timer.durationMs : null };
}

export function stopTurn(timer: TurnTimer): TurnTimer {
  return { ...timer, deadline: null };
}

export function remainingMs(timer: TurnTimer, now: number): number | null {
  if (timer.deadline === null) return null;
  return Math.max(0, timer.deadline - now);
}

export function isExpired(timer: TurnTimer, now: number): boolean {
  return timer.deadline !== null && now >= timer.deadline;
}

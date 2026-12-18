/**
 * One clock for same-screen games, so Pause really stops time.
 *
 * Local games read the time from gameNow() instead of Date.now(). While the
 * pause bar is up, gameNow() stands still; on resume it carries on from where
 * it stopped. Round timers, chess clocks and deadlines therefore lose nothing
 * while paused. Online rooms keep their own server-side pause and do not use this.
 */
let pausedAt: number | null = null;
let offset = 0;

export function gameNow(): number {
  return (pausedAt ?? Date.now()) - offset;
}

export function isGameClockPaused(): boolean {
  return pausedAt !== null;
}

export function pauseGameClock(at = Date.now()): void {
  if (pausedAt === null) pausedAt = at;
}

export function resumeGameClock(at = Date.now()): void {
  if (pausedAt === null) return;
  offset += Math.max(0, at - pausedAt);
  pausedAt = null;
}

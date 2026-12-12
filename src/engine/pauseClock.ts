/** A pausable countdown as plain data: it survives undo, re-renders and clock-driven tests. */
export interface PauseClock {
  total: number;
  left: number;
  /** When it started running (ms), or null while stopped. */
  at: number | null;
}
export const pcMake = (ms: number): PauseClock => ({ total: ms, left: ms, at: null });
export const pcLeft = (c: PauseClock, now: number) => (c.at !== null ? Math.max(0, c.left - (now - c.at)) : c.left);
export const pcStart = (c: PauseClock, now: number): PauseClock => (c.at === null ? { ...c, at: now } : c);
export const pcStop = (c: PauseClock, now: number): PauseClock => (c.at !== null ? { ...c, left: pcLeft(c, now), at: null } : c);
export const pcRunning = (c: PauseClock) => c.at !== null;
export const pcDone = (c: PauseClock, now: number) => pcLeft(c, now) <= 0;

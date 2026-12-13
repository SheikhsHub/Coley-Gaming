export type Side = 'w' | 'b';
export type ChessMode = 'classic' | 'race' | 'press';

export const opponent = (side: Side): Side => side === 'w' ? 'b' : 'w';

export interface ChessClock {
  balances: Record<Side, number>;
  side: Side;
  since: number;
}

export function startChessClock(minutes: number, now: number): ChessClock {
  const time = minutes * 60_000;
  return { balances: { w: time, b: time }, side: 'w', since: now };
}

export function timeLeft(clock: ChessClock, side: Side, now: number): number {
  return Math.max(0, clock.balances[side] - (clock.side === side ? Math.max(0, now - clock.since) : 0));
}

export function rewardMove(clock: ChessClock, mode: ChessMode, capture: boolean, now: number): ChessClock {
  const remaining = timeLeft(clock, clock.side, now);
  if (remaining === 0 || mode !== 'press') return clock;
  const earned = 30_000 + (capture ? 60_000 : 0);
  return { ...clock, balances: { ...clock.balances, [clock.side]: remaining + earned }, since: now };
}

export function switchChessClock(clock: ChessClock, now: number): ChessClock {
  const balance = timeLeft(clock, clock.side, now);
  if (balance === 0) return clock;
  return {
    balances: { ...clock.balances, [clock.side]: balance },
    side: opponent(clock.side),
    since: now,
  };
}

import { describe, expect, it, vi, afterEach } from 'vitest';
import { Chess } from 'chess.js';
import { gameNow, isGameClockPaused, pauseGameClock, resumeGameClock } from '../src/ui/gameClock';
import { canStillMate } from '../src/games/chess/timeout';
import { startChessClock, timeLeft } from '../src/games/chess/clock';

afterEach(() => { resumeGameClock(); vi.useRealTimers(); });

describe('same-screen game clock', () => {
  it('stands still while paused and carries on after', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const t0 = gameNow();
    vi.advanceTimersByTime(5_000);
    expect(gameNow() - t0).toBe(5_000);
    pauseGameClock();
    expect(isGameClockPaused()).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(gameNow() - t0).toBe(5_000);
    resumeGameClock();
    vi.advanceTimersByTime(1_000);
    expect(gameNow() - t0).toBe(6_000);
  });

  it('keeps a chess clock from running down during a pause', () => {
    vi.useFakeTimers();
    vi.setSystemTime(2_000_000);
    const clock = startChessClock(1, gameNow());
    pauseGameClock();
    vi.advanceTimersByTime(5 * 60_000);
    expect(timeLeft(clock, clock.side, gameNow())).toBe(60_000);
    resumeGameClock();
  });
});

describe('chess loss on time needs mating material', () => {
  it('a lone king or king with one minor piece cannot mate', () => {
    expect(canStillMate(new Chess('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), 'b')).toBe(false);
    expect(canStillMate(new Chess('4k3/8/8/8/8/8/8/3NK3 w - - 0 1'), 'w')).toBe(false);
    expect(canStillMate(new Chess('4k3/8/8/8/8/8/8/3BK3 w - - 0 1'), 'w')).toBe(false);
  });
  it('a queen, rook, pawn or two minors can', () => {
    expect(canStillMate(new Chess('4k3/8/8/8/8/8/8/3QK3 w - - 0 1'), 'w')).toBe(true);
    expect(canStillMate(new Chess('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'), 'w')).toBe(true);
    expect(canStillMate(new Chess('4k3/8/8/8/8/8/8/2NNK3 w - - 0 1'), 'w')).toBe(true);
    expect(canStillMate(new Chess(), 'b')).toBe(true);
  });
});

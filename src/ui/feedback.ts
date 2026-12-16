/**
 * Tactile feedback (vibration/haptics) for All Here.
 * Uses navigator.vibrate on web/Android and provides a single hook point
 * to bind Capacitor Haptics on iOS before App Store submission.
 */
export type HapticKind = 'tap' | 'success' | 'error' | 'win';

const PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 10,
  success: [14, 24, 18],
  error: [28, 28, 36],
  win: [18, 30, 18, 30, 42],
};

export function haptic(kind: HapticKind): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    navigator.vibrate?.(PATTERNS[kind]);
  } catch {
    /* haptics unavailable */
  }
}

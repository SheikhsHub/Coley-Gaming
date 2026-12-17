/**
 * Tactile feedback (vibration/haptics) for All Here.
 *
 * Automatically uses native iOS Taptic Engine when wrapped in Capacitor
 * (`@capacitor/haptics`) and falls back gracefully to `navigator.vibrate`
 * on Android / supported web browsers.
 */
export type HapticKind = 'tap' | 'success' | 'error' | 'win';

interface CapacitorHapticsPlugin {
  impact?: (opts: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void> | void;
  notification?: (opts: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void> | void;
}

interface WindowWithCapacitor extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: { Haptics?: CapacitorHapticsPlugin };
  };
}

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
    const capHaptics = (window as WindowWithCapacitor).Capacitor?.Plugins?.Haptics;
    if (capHaptics) {
      if (kind === 'tap') void capHaptics.impact?.({ style: 'LIGHT' });
      else if (kind === 'success') void capHaptics.notification?.({ type: 'SUCCESS' });
      else if (kind === 'error') void capHaptics.notification?.({ type: 'ERROR' });
      else {
        void capHaptics.impact?.({ style: 'HEAVY' });
        void capHaptics.notification?.({ type: 'SUCCESS' });
      }
      return;
    }
    navigator.vibrate?.(PATTERNS[kind]);
  } catch {
    /* haptics unavailable */
  }
}

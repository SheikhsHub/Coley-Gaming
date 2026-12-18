/**
 * Where the app talks to and what address it shares.
 *
 * On the web the page and the room server share one origin, so relative
 * paths work and links use the page's own address. Inside the native iOS
 * shell (Capacitor) the bundled page runs at capacitor://localhost, so API
 * calls must go to the live site and shared links must point at it too.
 */
export const PUBLIC_ORIGIN = 'https://coley-gaming.vercel.app';

/** Origins the native shell serves the bundled app from. Mirrored in server/handler.ts. */
export const NATIVE_ORIGINS = ['capacitor://localhost', 'https://localhost', 'http://localhost'] as const;

interface CapacitorWindow {
  Capacitor?: { isNativePlatform?: () => boolean };
}

export function isNativeShell(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as CapacitorWindow).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

/** The room server endpoint: relative on the web, absolute in the native shell. */
export function apiUrl(): string {
  return isNativeShell() ? `${PUBLIC_ORIGIN}/api/room` : '/api/room';
}

/** The address to put in links people share (invites, groups, daily puzzles). */
export function shareOrigin(): string {
  return isNativeShell() ? PUBLIC_ORIGIN : window.location.origin;
}

/** The path part for shared links (the shell's local path means nothing to others). */
export function sharePath(): string {
  return isNativeShell() ? '/' : window.location.pathname;
}

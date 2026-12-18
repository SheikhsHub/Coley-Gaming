// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { apiUrl, isNativeShell, PUBLIC_ORIGIN, shareOrigin, sharePath } from '../src/online/origin';
import { OPTIONS, POST } from '../server/handler';

type W = Window & { Capacitor?: { isNativePlatform?: () => boolean } };
const setNative = (on: boolean) => {
  (window as W).Capacitor = on ? { isNativePlatform: () => true } : undefined;
};
afterEach(() => setNative(false));

describe('native shell addresses', () => {
  it('uses relative API and page origin on the web', () => {
    expect(isNativeShell()).toBe(false);
    expect(apiUrl()).toBe('/api/room');
    expect(shareOrigin()).toBe(window.location.origin);
  });

  it('calls the live site and shares live links inside the app', () => {
    setNative(true);
    expect(apiUrl()).toBe(`${PUBLIC_ORIGIN}/api/room`);
    expect(shareOrigin()).toBe(PUBLIC_ORIGIN);
    expect(sharePath()).toBe('/');
  });
});

describe('room server CORS', () => {
  const req = (origin: string | null, method = 'OPTIONS') =>
    new Request('https://coley-gaming.vercel.app/api/room', { method, headers: origin ? { origin } : {} });

  it('allows the app shell origin on preflight', async () => {
    const res = await OPTIONS(req('capacitor://localhost'));
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');
    expect(res.headers.get('access-control-allow-headers')).toContain('authorization');
  });

  it('gives no CORS headers to other sites', async () => {
    const res = await OPTIONS(req('https://evil.example'));
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('adds CORS headers to POST responses for the app, even on errors', async () => {
    const res = await POST(req('capacitor://localhost', 'POST'));
    expect(res.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');
  });
});

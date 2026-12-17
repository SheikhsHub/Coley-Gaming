import { describe, expect, it } from 'vitest';
import { normaliseCode, roomConfig, roomLink } from '../src/ui/RoomScreen';
import { defaultProfile } from '../src/ui/players';
import { CODE_RE } from '../src/online/protocol';

describe('room helpers', () => {
  it('cleans typed codes', () => {
    expect(normaliseCode(' ab-cd e ')).toBe('ABCDE');
    expect(CODE_RE.test(normaliseCode('abcde'))).toBe(true);
    expect(CODE_RE.test(normaliseCode('abc0e'))).toBe(false);
  });

  it('builds room invite links with optional host name', () => {
    const prev = globalThis.window;
    Object.defineProperty(globalThis, 'window', { value: { location: { origin: 'https://allhere.app' } }, configurable: true });
    try {
      expect(roomLink('ABCDE')).toBe('https://allhere.app/?room=ABCDE');
      expect(roomLink('ABCDE', 'Dad')).toBe('https://allhere.app/?room=ABCDE&host=Dad');
    } finally {
      Object.defineProperty(globalThis, 'window', { value: prev, configurable: true });
    }
  });

  it('turns people into joinable seats and keeps computers', () => {
    const c = roomConfig('spades', {
      profiles: [0, 1, 2, 3].map(defaultProfile),
      seats: [{ kind: 'human' }, { kind: 'computer', level: 'simple' }, { kind: 'human' }, { kind: 'computer', level: 'challenging' }],
      timerOn: true,
      settings: { removed: 'CD' },
    });
    expect(c.seats).toEqual(['remote', 'simple', 'remote', 'challenging']);
    expect(c.game).toBe('spades');
    expect(c.settings).toEqual({ removed: 'CD' });
  });
});

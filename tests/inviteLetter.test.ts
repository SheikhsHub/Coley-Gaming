import { describe, expect, it } from 'vitest';
import { inviteLetter } from '../src/ui/RoomScreen';

describe('inviteLetter', () => {
  it('reads like a letter from the host, with the room code', () => {
    const text = inviteLetter('Sheikh', 'Spades', 'ABCDE');
    expect(text.startsWith('You’re Invited')).toBe(true);
    expect(text).toContain('Sheikh requests the pleasure of your company at the All Here table for a game of Spades.');
    expect(text).toContain('Room code: ABCDE');
    expect(text).toContain('Pull Up A Chair');
    expect(text.trim().endsWith('With warm regards,\nSheikh')).toBe(true);
  });
  it('works without a host name or game', () => {
    const text = inviteLetter(undefined, undefined, 'QWERT');
    expect(text).toContain('You are warmly requested the pleasure of your company at the All Here table.');
    expect(text).toContain('Your Host');
  });
});

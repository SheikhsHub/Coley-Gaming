/** The rules-free setup lists stay in step with the packs, rules and server. */
import { describe, expect, it } from 'vitest';
import { PACK_IDS, PACK_LABELS, PICTURE_IDS, WORD_IDS } from '../src/games/clockclash/packIndex';
import { PACKS } from '../src/games/clockclash/packs';
import { PICTURE_PACKS } from '../src/games/clockclash/picturePacks';
import { ONLINE_GAME_IDS, isOnlineGame } from '../src/games/options';
import { ONLINE_GAMES } from '../src/online/registry';

describe('rules-free option lists', () => {
  it('Clock Clash pack index matches the packs', () => {
    expect([...PICTURE_IDS]).toEqual(Object.keys(PICTURE_PACKS));
    expect(Object.keys(PACKS).sort()).toEqual([...PACK_IDS].sort());
    for (const id of PACK_IDS) expect(PACK_LABELS[id]).toBe(PACKS[id].label);
    expect(WORD_IDS.length + PICTURE_IDS.length).toBe(PACK_IDS.length);
  });

  it('online game ids match the server registry', () => {
    expect([...ONLINE_GAME_IDS].sort()).toEqual(Object.keys(ONLINE_GAMES).sort());
    expect(isOnlineGame('spades')).toBe(true);
    expect(isOnlineGame('toString')).toBe(false);
  });
});

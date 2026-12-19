import { createRoomService, memoryStore } from '../server/rooms';
import { seededRng } from '../src/engine/rng';
import { ONLINE_GAMES } from '../src/online/registry';
import { defaultProfile } from '../src/ui/players';
import { GAMES } from '../src/games/catalog';
import type { RoomConfig, RoomResponse } from '../src/online/protocol';

const ok = (r: RoomResponse) => { if (!r.ok) throw new Error(r.error); return r.view; };

describe('smoke: host -> invite -> join -> ready -> start, every online game', () => {
  for (const id of Object.keys(ONLINE_GAMES)) {
    it(id, async () => {
      const info = GAMES.find((g) => g.id === id);
      const players = Math.max(2, info?.minPlayers ?? 2);
      let t = 1_000_000;
      const svc = createRoomService(memoryStore(), { now: () => t, rng: seededRng(11) });
      const seats = Array.from({ length: players }, () => 'remote') as RoomConfig['seats'];
      const cfg: RoomConfig = { game: id as RoomConfig['game'], seats, profiles: seats.map((_, i) => defaultProfile(i)), timerOn: false };
      let step = 'create';
      try {
        const created = ok(await svc.handle('host', { action: 'create', config: cfg, name: 'Host' }));
        const code = created.code;
        step = 'join';
        for (let i = 1; i < players; i++) ok(await svc.handle('g' + i, { action: 'join', code: code.toLowerCase(), name: 'Guest' + i }));
        step = 'ready';
        ok(await svc.handle('host', { action: 'ready', code, ready: true }));
        for (let i = 1; i < players; i++) ok(await svc.handle('g' + i, { action: 'ready', code, ready: true }));
        step = 'start';
        const started = ok(await svc.handle('host', { action: 'start', code }));
        step = 'guest view';
        const gv = ok(await svc.handle('g1', { action: 'view', code }));
        expect(started.phase).toBe('playing');
        expect(gv.phase).toBe('playing');
      } catch (e) {
        throw new Error(`${id} failed at ${step}: ${(e as Error).message}`);
      }
    });
  }
});

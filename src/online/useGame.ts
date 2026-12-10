/**
 * One hook for game screens: one-screen play (`useLocalGame`) or a remote
 * room (`useOnlineGame`). `online` never changes during a screen's life, so
 * the same underlying hook runs on every render.
 */
import type { GameRules } from '../engine/types';
import { shortCode, type Commitment } from '../engine/fairplay';
import { useMineLock } from '../ui/GameChrome';
import { useLocalGame, type LocalGameConfig } from '../ui/useLocalGame';
import { useOnlineGame, type OnlineHandle } from './useOnlineGame';
import type { SeatView } from './protocol';

export type { OnlineHandle } from './useOnlineGame';

export function useGame<S, M, O>(rules: GameRules<S, M, O>, config: LocalGameConfig<O>, hold: boolean, online?: OnlineHandle) {
  /* eslint-disable react-hooks/rules-of-hooks -- `online` is fixed for the screen's lifetime */
  return online ? useOnlineGame<S, M>(online, config.soundFor) : useLocalGame(rules, config, hold);
}

/**
 * The fair-play lock. On one screen this device commits to the map; online the
 * server did, and the browser learns the map and secret only at the end.
 */
export function useFairLock(map: number[], game: object): { lock: { secret: string; commitment: Commitment } | null; map: number[] } {
  const local = useMineLock('view' in game ? [] : map);
  if (!('view' in game)) return { lock: local, map };
  const l = (game as { view: SeatView }).view.lock;
  if (!l) return { lock: null, map: [] };
  return { lock: { secret: l.secret ?? '', commitment: { hash: l.hash, short: shortCode(l.hash) } }, map: l.map ?? [] };
}

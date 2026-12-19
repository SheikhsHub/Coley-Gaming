/**
 * Runs a remote game on this device: the server referees, this hook keeps the
 * latest view of this player's seat and sends taps as moves.
 *
 * Returns the same shape as `useLocalGame`, so game screens work unchanged.
 *
 * Reconnects: the live channel resubscribes on its own; on top of that the
 * view is re-fetched when the page becomes visible, when the network comes
 * back, and every few seconds as a backstop.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../engine/types';
import type { SeatController, SessionState } from '../engine/session';
import { createTimer } from '../engine/timer';
import type { SoundName } from '../ui/sound';
import { playEventSounds } from '../ui/useLocalGame';
import { roomCall, watchSeat } from './client';
import type { RoomConfig, SeatView } from './protocol';

export interface OnlineHandle {
  code: string;
  mySeat: Seat;
  initial: SeatView;
  /** Called with every newer view (the room screen uses it for the lobby and exit). */
  onView?: (v: SeatView) => void;
  /** Called when the server turns down something this device asked for. */
  onError?: (message: string) => void;
}

/** True when `view` carries events not yet heard. Older servers send no eventSeq, so they fall back to the version. */
export function isNewEvents(heard: { version: number; seq?: number }, view: { version: number; eventSeq?: number }): boolean {
  if (view.version <= heard.version) return false;
  return view.eventSeq === undefined || heard.seq === undefined || view.eventSeq > heard.seq;
}

export function seatControllers(config: RoomConfig): SeatController[] {
  return config.seats.map((s) => (s === 'remote' ? { kind: 'human' } : { kind: 'computer', level: s }));
}

const POLL_MS = 5000;
const COMPUTER_MS = 700;
/** Devices other than the host nudge the server only if the host seems away. */
const BACKUP_DRIVER_MS = 2500;

/**
 * Keeps the newest view of a room for one seat: live updates, re-fetch on
 * reconnect, and a slow poll as a backstop. Used by the lobby and the game.
 */
export function useRoomView(code: string, mySeat: Seat, initial: SeatView, onView?: (v: SeatView) => void) {
  const [view, setView] = useState<SeatView>(initial);
  const [live, setLive] = useState(false);
  // Server clock minus this device's clock, so deadlines line up.
  const offset = useRef(initial.serverNow - Date.now());
  const latest = useRef(initial);

  const resync = useRef<() => void>(() => {});
  const accept = useCallback(
    (v: SeatView, own = false) => {
      // Seats renumber when someone leaves: a push for another seat is never shown; fetch our own view instead.
      if (!own && v.seat !== mySeat) {
        resync.current();
        return;
      }
      if (v.code !== code || v.version < latest.current.version) return;
      if (v.version === latest.current.version && v.serverNow <= latest.current.serverNow) return;
      offset.current = v.serverNow - Date.now();
      latest.current = v;
      setView(v);
      onView?.(v);
    },
    [code, onView, mySeat],
  );

  const refresh = useCallback(async () => {
    const r = await roomCall({ action: 'view', code });
    if (r.ok) accept(r.view, true);
    return r;
  }, [code, accept]);
  resync.current = () => void refresh();

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void watchSeat(code, mySeat, accept, (on) => {
      setLive(on);
      if (on) void refresh();
    })
      .then((unsub) => (cancelled ? unsub() : (stop = unsub)))
      .catch(() => setLive(false));
    const again = () => document.visibilityState === 'visible' && void refresh();
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    const poll = setInterval(again, POLL_MS);
    return () => {
      cancelled = true;
      stop?.();
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', again);
      clearInterval(poll);
    };
  }, [code, mySeat, accept, refresh]);

  const serverNow = useCallback(() => Date.now() + offset.current, []);
  return { view, live, accept, refresh, serverNow };
}

export function useOnlineGame<S, M>(handle: OnlineHandle, soundFor: (e: GameEvent) => SoundName | null) {
  const { code, mySeat } = handle;
  const { view, live, accept, refresh, serverNow } = useRoomView(code, mySeat, handle.initial, handle.onView);
  const [now, setNow] = useState(serverNow);
  const [error, setErrorState] = useState<string | null>(null);
  const onError = handle.onError;
  const setError = useCallback(
    (e: string | null) => {
      setErrorState(e);
      if (e) onError?.(e);
    },
    [onError],
  );
  const seats = useMemo(() => seatControllers(view.config), [view.config]);
  const playing = view.phase === 'playing';

  // Sounds, once per new set of events. A pause or resume bumps the version but repeats the
  // old events, so the room's eventSeq (not the version) decides what is new.
  const heard = useRef({ version: view.version, seq: view.eventSeq });
  useEffect(() => {
    if (!isNewEvents(heard.current, view)) return;
    heard.current = { version: view.version, seq: view.eventSeq };
    playEventSounds(view.lastEvents, soundFor, view.config.game);
  }, [view.version, view.eventSeq, view.lastEvents, soundFor]);
  // Screens key their own effects (banners, notices, haptics) on the events array. Hand them
  // the same array until the events really change, so a repeated update cannot re-trigger them.
  const stableEvents = useRef({ seq: view.eventSeq, events: view.lastEvents });
  if (view.eventSeq === undefined || view.eventSeq !== stableEvents.current.seq) stableEvents.current = { seq: view.eventSeq, events: view.lastEvents };
  const lastEvents = stableEvents.current.events;

  // Clock: show the countdown and ask the server to end an expired turn.
  const lastNudge = useRef(0);
  const iAmHost = view.host === view.members.find((m) => m.seat === mySeat)?.userId;
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const t = serverNow();
      setNow(t);
      const v = view;
      if (t - lastNudge.current < 1000) return;
      if (v.paused) {
        if (t >= v.paused.expiresAt) {
          lastNudge.current = t;
          void roomCall({ action: 'tick', code }).then((r) => r.ok && accept(r.view));
        }
        return;
      }
      const waited = t - Math.max(v.serverNow, v.resumeAt);
      const driver = iAmHost || waited > BACKUP_DRIVER_MS;
      if (v.deadline !== null && t >= v.deadline && t >= v.resumeAt && (v.turnSeat === mySeat || driver)) {
        lastNudge.current = t;
        void roomCall({ action: 'tick', code }).then((r) => r.ok && accept(r.view));
        return;
      }
      const computerTurn = v.turnSeat !== null && seats[v.turnSeat]?.kind === 'computer';
      if (computerTurn && driver && t >= v.resumeAt && t >= (v.computerAt ?? v.serverNow + COMPUTER_MS)) {
        lastNudge.current = t;
        void roomCall({ action: 'step', code }).then((r) => r.ok && accept(r.view));
      }
    }, 250);
    return () => clearInterval(id);
  }, [playing, view, seats, mySeat, iAmHost, code, accept, serverNow]);

  const humanMove = useCallback(
    (by: Seat, move: M) => {
      if (by !== mySeat) return;
      setError(null);
      return roomCall({ action: 'move', code, version: view.version, move }).then((r) => {
        if (r.ok) accept(r.view);
        else if (r.error === 'stale') void refresh();
        else setError(r.error);
      });
    },
    [code, mySeat, view, accept, refresh, setError],
  );

  const startAgain = useCallback(() => {
    void roomCall({ action: 'start', code }).then((r) => (r.ok ? accept(r.view) : setError(r.error)));
  }, [code, accept, setError]);
  // Only the host can start the next game; others see a waiting note instead.
  const restart = iAmHost ? startAgain : undefined;

  const session: SessionState<S> = useMemo(
    () => ({
      game: view.game as S,
      seats,
      timer: { ...createTimer(view.config.timerOn), deadline: view.deadline },
      timedSeat: view.turnSeat,
      status: view.status,
      lastEvents,
    }),
    [view, seats, lastEvents],
  );

  const seat = playing ? view.turnSeat : null;
  return {
    session,
    now,
    seat,
    isHumanTurn: seat !== null && seat === mySeat,
    paused: playing && now < view.resumeAt,
    remaining: view.deadline === null || !playing ? null : Math.max(0, view.deadline - now),
    humanMove,
    restart,
    view,
    live,
    error,
    iAmHost,
  };
}


import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameEvent, GameRules, Rng, Seat } from '../engine/types';
import { mayMove, playComputerTurn, playMove, startSession, tick, type SeatController, type SessionState } from '../engine/session';
import { createTimer, remainingMs, startTurn } from '../engine/timer';
import { cryptoRng } from '../engine/rng';
import { play, type SoundName } from './sound';

const COMPUTER_DELAY_MS = 700;

/** One sound per update; the most dramatic wins. */
export function playEventSounds(events: GameEvent[], soundFor: (e: GameEvent) => SoundName | null, gameId?: string) {
  const sounds = new Set<SoundName>();
  for (const e of events) {
    const s = e.kind === 'timeout' ? 'timeout' : soundFor(e);
    if (s) sounds.add(s);
  }
  for (const s of ['win', 'promotion', 'explosion', 'surprise', 'capture', 'good', 'close', 'wrong', 'timeout', 'move'] as SoundName[]) {
    if (sounds.has(s)) {
      play(s, gameId);
      break;
    }
  }
}

export interface LocalGameConfig<O> {
  seats: SeatController[];
  options: O;
  timerOn: boolean;
  turnSeconds: number;
  /** Maps a game event to a sound, or null for silence. */
  soundFor: (e: GameEvent) => SoundName | null;
}

/** Runs a one-screen game: clock, computer turns, sounds. */
/**
 * `hold` pauses the game (no computer moves, no timeouts), e.g. while a
 * finished trick or a score summary is on screen. The turn timer restarts
 * when the hold ends.
 */
export function useLocalGame<S, M, O>(rules: GameRules<S, M, O>, config: LocalGameConfig<O>, hold = false) {
  const rng = useRef<Rng>(cryptoRng()).current;
  const make = useCallback(
    () =>
      startSession(rules, config.seats, config.options, createTimer(config.timerOn, config.turnSeconds * 1000), rng, Date.now()),
    [rules],
  );
  const [session, setSession] = useState<SessionState<S>>(make);
  const [now, setNow] = useState(Date.now);

  // Sounds for whatever just happened.
  useEffect(() => playEventSounds(session.lastEvents, config.soundFor, rules.id), [session.lastEvents]);

  // Clock.
  useEffect(() => {
    if (session.status.kind !== 'playing' || hold) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setSession((s) => tick(rules, s, t));
    }, 200);
    return () => clearInterval(id);
  }, [rules, session.status.kind, hold]);

  // A hold ends: give the player a fresh turn timer.
  const wasHeld = useRef(hold);
  useEffect(() => {
    if (wasHeld.current && !hold) setSession((s) => (s.timedSeat === null ? s : { ...s, timer: startTurn(s.timer, Date.now()) }));
    wasHeld.current = hold;
  }, [hold]);

  // Computer turns.
  const seat = session.status.kind === 'playing' ? rules.currentSeat(session.game) : null;
  useEffect(() => {
    if (hold || seat === null || session.seats[seat]?.kind !== 'computer') return;
    const id = setTimeout(() => setSession((s) => playComputerTurn(rules, s, rng, Date.now())), rules.computerDelayMs?.(session.game) ?? COMPUTER_DELAY_MS);
    return () => clearTimeout(id);
  }, [rules, rng, seat, session.game, session.seats, hold]);

  const humanMove = useCallback(
    (by: Seat, move: M) => {
      setSession((s) => {
        if (s.status.kind !== 'playing' || !mayMove(rules, s.game, by) || s.seats[by]?.kind !== 'human') return s;
        // Ignore a move the rules reject (e.g. a stale tap) instead of crashing.
        try {
          return playMove(rules, s, by, move, rng, Date.now());
        } catch {
          return s;
        }
      });
    },
    [rules, rng],
  );

  const restart = useCallback(() => setSession(make()), [make]);

  return {
    session,
    seat,
    isHumanTurn: seat !== null && session.seats[seat]?.kind === 'human',
    remaining: remainingMs(session.timer, now),
    humanMove,
    restart,
  };
}

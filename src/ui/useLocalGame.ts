import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameEvent, GameRules, Rng, Seat } from '../engine/types';
import { playComputerTurn, playMove, startSession, tick, type SeatController, type SessionState } from '../engine/session';
import { createTimer, remainingMs } from '../engine/timer';
import { cryptoRng } from '../engine/rng';
import { play, type SoundName } from './sound';

const COMPUTER_DELAY_MS = 700;

export interface LocalGameConfig<O> {
  seats: SeatController[];
  options: O;
  timerOn: boolean;
  turnSeconds: number;
  /** Maps a game event to a sound, or null for silence. */
  soundFor: (e: GameEvent) => SoundName | null;
}

/** Runs a one-screen game: clock, computer turns, sounds. */
export function useLocalGame<S, M, O>(rules: GameRules<S, M, O>, config: LocalGameConfig<O>) {
  const rng = useRef<Rng>(cryptoRng()).current;
  const make = useCallback(
    () =>
      startSession(rules, config.seats, config.options, createTimer(config.timerOn, config.turnSeconds * 1000), rng, Date.now()),
    [rules],
  );
  const [session, setSession] = useState<SessionState<S>>(make);
  const [now, setNow] = useState(Date.now);

  // Sounds for whatever just happened.
  useEffect(() => {
    const sounds = new Set<SoundName>();
    for (const e of session.lastEvents) {
      const s = e.kind === 'timeout' ? 'timeout' : config.soundFor(e);
      if (s) sounds.add(s);
    }
    // One sound per update; the most dramatic wins.
    for (const s of ['win', 'explosion', 'capture', 'timeout', 'move'] as SoundName[]) {
      if (sounds.has(s)) {
        play(s);
        break;
      }
    }
  }, [session.lastEvents]);

  // Clock.
  useEffect(() => {
    if (session.status.kind !== 'playing') return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setSession((s) => tick(rules, s, t));
    }, 200);
    return () => clearInterval(id);
  }, [rules, session.status.kind]);

  // Computer turns.
  const seat = session.status.kind === 'playing' ? rules.currentSeat(session.game) : null;
  useEffect(() => {
    if (seat === null || session.seats[seat]?.kind !== 'computer') return;
    const id = setTimeout(() => setSession((s) => playComputerTurn(rules, s, rng, Date.now())), COMPUTER_DELAY_MS);
    return () => clearTimeout(id);
  }, [rules, rng, seat, session.game, session.seats]);

  const humanMove = useCallback(
    (by: Seat, move: M) => {
      setSession((s) => {
        if (s.status.kind !== 'playing' || rules.currentSeat(s.game) !== by || s.seats[by]?.kind !== 'human') return s;
        return playMove(rules, s, by, move, rng, Date.now());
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

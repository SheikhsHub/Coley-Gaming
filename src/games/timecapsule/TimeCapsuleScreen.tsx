import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { EVENTS } from './events';
import { canMove, eventOf, isDouble, isSudden, timeCapsuleRules, yearRange, type CapsuleReveal, type Era } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'locked' ? 'move' : e.kind === 'reveal' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

export function TimeCapsuleScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  events,
  era,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  events: number;
  era: Era;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<CapsuleReveal | null>(null);
  const config = useMemo(() => ({ seats, options: { events, era }, timerOn, turnSeconds, soundFor }), [seats, events, era, timerOn, turnSeconds]);
  const game = useGame(timeCapsuleRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const [lo, hi] = yearRange(s.era);
  const mid = Math.round((lo + hi) / 2);
  const [year, setYear] = useState(mid);

  // Online every update is a fresh copy of the state, so compare reveals by which event they were.
  const lastKey = s.last ? `${s.last.event}:${s.idx}:${s.result.kind}` : null;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (s.last && lastKey !== seen.current) {
      seen.current = lastKey;
      setShown(s.last);
    }
  }, [s.last, lastKey]);
  useEffect(() => {
    if (!online || !shown || over) return;
    const t = setTimeout(() => setShown(null), 5000);
    return () => clearTimeout(t);
  }, [online, shown, over]);

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const caller: Seat | null = online ? (canMove(s, online.mySeat) ? online.mySeat : null) : game.isHumanTurn && game.seat !== null ? game.seat : null;
  // Each new event, or each new person on one screen, starts the picker in the middle.
  useEffect(() => setYear(mid), [s.idx, caller, mid]);
  const ev = eventOf(s);
  const shared = !online && humans.length > 1;
  const locked = (i: number) => (!s.inPlay.includes(i) ? 'sits out' : s.order.includes(i) ? 'locked in 🔒' : 'thinking…');
  const nudge = (d: number) => setYear((y) => Math.min(hi, Math.max(lo, y + d)));
  const pts = ev.v * (isDouble(s) ? 2 : 1);

  const line = over
    ? 'Game over'
    : shown
      ? 'Here’s the year'
      : caller !== null
        ? `${names[caller]}, what year?${shared ? ' (Everyone else, look away!)' : ''}`
        : online && s.order.includes(online.mySeat)
          ? 'Locked in. Waiting for the others…'
          : 'Waiting for guesses…';

  return (
    <main className="play theme-timecapsule">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Time Capsule</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((p, i) => (
          <li key={i} className={`dm-seat ${s.inPlay.includes(i) && !s.order.includes(i) && !over ? 'active' : ''}`} style={seatStyle(p)}>
            <span className="seat-badge small">
              <Icon id={p.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">{p.name}</span>
              <span className="chip-sub">
                {s.scores[i]}
                {over || shown ? '' : ` · ${locked(i)}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {shown ? (
        <RevealCard r={shown} names={names} onNext={over ? undefined : () => setShown(null)} online={!!online} />
      ) : (
        !over && (
          <>
            <section className="ff-card tc-card">
              <p className="ff-kicker">
                {isSudden(s) ? 'Sudden death' : `Event ${s.idx + 1} of ${s.total}`} · {ev.cat} · {pts}
                {isDouble(s) ? ' · last one, double!' : ''}
              </p>
              <p className="ff-claim">{ev.t}</p>
              <p className="ff-stakes">Closest wins {pts} · exact year pays {pts * 2}</p>
            </section>
            {caller !== null && (
              <section className="tc-picker">
                <p className="tc-year" aria-live="polite">
                  {year}
                </p>
                <input
                  className="tc-range"
                  type="range"
                  min={lo}
                  max={hi}
                  value={year}
                  aria-label="Year"
                  onChange={(e) => setYear(Number(e.target.value))}
                />
                <div className="tc-nudges">
                  <button onClick={() => nudge(-5)}>−5</button>
                  <button onClick={() => nudge(-1)}>−1</button>
                  <button onClick={() => nudge(1)}>+1</button>
                  <button onClick={() => nudge(5)}>+5</button>
                </div>
                <button className="primary tc-lock" onClick={() => game.humanMove(caller, { kind: 'guess', year })}>
                  Lock in {year}
                </button>
              </section>
            )}
          </>
        )
      )}
    </main>
  );
}

function RevealCard({ r, names, onNext, online }: { r: CapsuleReveal; names: string[]; onNext?: () => void; online: boolean }) {
  const ev = EVENTS[r.event]!;
  return (
    <section className="ff-card tc-card reveal" aria-live="polite">
      <p className="ff-kicker">
        {r.sudden ? 'Sudden death' : r.double ? 'Last one, double' : 'The year'} · {ev.cat}
      </p>
      <p className="ff-claim">{ev.t}</p>
      <p className="tc-stamp">{ev.y}</p>
      {ev.note && <p className="ff-why">{ev.note}</p>}
      <ul className="ff-results">
        {r.guesses.map((g, i) =>
          g === null && r.gains[i] === 0 ? null : (
            <li key={i} className={r.gains[i]! > 0 ? 'ok' : 'no'}>
              {names[i]} {g === null ? 'didn’t guess' : `said ${g}`}
              {g !== null && g === ev.y ? ' 🎯 exact!' : ''} {r.gains[i]! > 0 ? `+${r.gains[i]}` : ''}
            </li>
          ),
        )}
      </ul>
      {onNext && (
        <button className="primary" onClick={onNext}>
          {online ? 'Got it' : 'Next event'}
        </button>
      )}
    </section>
  );
}

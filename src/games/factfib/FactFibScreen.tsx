import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { CARDS } from './cards';
import { canMove, cardOf, factFibRules, sudden, type Reveal } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'locked' ? 'move' : e.kind === 'reveal' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

const word = (b: boolean) => (b ? 'FACT' : 'FIB');
/** The real story without its leading "Fact." or "Fib.", which the stamp already shows. */
const story = (why: string) => {
  const rest = why.replace(/^(Fact|Fib)[.,:]?\s*/, '');
  return rest.charAt(0).toUpperCase() + rest.slice(1);
};

export function FactFibScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  cards,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  cards: number;
}) {
  const names = profiles.map((p) => p.name);
  // The reveal stays up until someone taps on; on one screen the game waits for it.
  const [shown, setShown] = useState<Reveal | null>(null);
  const config = useMemo(() => ({ seats, options: { cards }, timerOn, turnSeconds, soundFor }), [seats, cards, timerOn, turnSeconds]);
  const game = useGame(factFibRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  // Online every update is a fresh copy of the state, so compare reveals by which card they were.
  const lastKey = s.last ? `${s.last.card}:${s.idx}:${s.result.kind}` : null;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (s.last && lastKey !== seen.current) {
      seen.current = lastKey;
      setShown(s.last);
    }
  }, [s.last, lastKey]);
  // Online the next card is already running: close the reveal by itself after a few seconds.
  useEffect(() => {
    if (!online || !shown || over) return;
    const t = setTimeout(() => setShown(null), 4500);
    return () => clearTimeout(t);
  }, [online, shown, over]);

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  // Who taps now: online, me; on one screen, the first person still to call.
  const caller: Seat | null = online ? (canMove(s, online.mySeat) ? online.mySeat : null) : game.isHumanTurn && game.seat !== null ? game.seat : null;
  const card = cardOf(s);
  const shared = !online && humans.length > 1;
  const locked = (i: number) => !s.inPlay.includes(i) ? 'sits out' : s.order.includes(i) ? 'locked in 🔒' : 'thinking…';

  const line = over
    ? 'Game over'
    : shown
      ? 'Here’s the answer'
      : caller !== null
      ? `${names[caller]}, fact or fib?${shared ? ' (Everyone else, look away!)' : ''}`
      : online && s.order.includes(online.mySeat)
        ? 'Locked in. Waiting for the others…'
        : 'Waiting for calls…';

  return (
    <main className="play theme-factfib">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Fact or Fib</h1>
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
                {s.scores[i]}{over || shown ? '' : ` · ${locked(i)}`}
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
            <section className="ff-card">
              <p className="ff-kicker">
                {sudden(s) ? 'Sudden death' : `Card ${s.idx + 1} of ${s.total}`} · {card.cat} · {card.v}
              </p>
              <p className="ff-claim">{card.s}</p>
              <p className="ff-stakes">
                Right +{card.v} · wrong −{card.v / 2} · fastest right +{card.v / 2}
              </p>
            </section>
            {caller !== null && (
              <div className="ff-calls">
                <button className="ff-btn fact" onClick={() => game.humanMove(caller, { kind: 'call', fact: true })}>
                  👍 Fact
                </button>
                <button className="ff-btn fib" onClick={() => game.humanMove(caller, { kind: 'call', fact: false })}>
                  👎 Fib
                </button>
              </div>
            )}
          </>
        )
      )}
    </main>
  );
}

function RevealCard({ r, names, onNext, online }: { r: Reveal; names: string[]; onNext?: () => void; online: boolean }) {
  const card = CARDS[r.card]!;
  return (
    <section className="ff-card reveal" aria-live="polite">
      <p className="ff-kicker">
        {r.sudden ? 'Sudden death' : 'The answer'} · {card.cat} · {card.v}
      </p>
      <p className="ff-claim">{card.s}</p>
      <p className={`ff-stamp ${card.t ? 'fact' : 'fib'}`}>{word(card.t)}</p>
      {/* The stamp already says Fact or Fib; show only the real story. */}
      {story(card.why) && <p className="ff-why">{story(card.why)}</p>}
      <ul className="ff-results">
        {r.picks.map((p, i) =>
          p === null && r.gains[i] === 0 ? null : (
            <li key={i} className={r.gains[i]! > 0 ? 'ok' : 'no'}>
              {names[i]} {p === null ? 'didn’t call' : `said ${word(p)}`} {r.gains[i]! > 0 ? `+${r.gains[i]}` : r.gains[i]! < 0 ? `−${-r.gains[i]!}` : ''}
              {r.fastest === i ? ' ⚡ fastest' : ''}
            </li>
          ),
        )}
      </ul>
      {onNext && (
        <button className="primary" onClick={onNext}>
          {online ? 'Got it' : 'Next card'}
        </button>
      )}
    </section>
  );
}

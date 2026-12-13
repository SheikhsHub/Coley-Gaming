import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, seatStyle, useNewMatch, TurnTag, turnLabel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { PACKS } from './packs';
import { WRONG_MS, atOf, cardOf, clockRules, packOf, type PackChoice, type RoundResult } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'right' ? 'move' : e.kind === 'wrong' ? 'timeout' : e.kind === 'out' ? 'explosion' : e.kind === 'round' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

const secs = (ms: number) => (ms >= 10_000 ? String(Math.ceil(ms / 1000)) : (Math.max(0, ms) / 1000).toFixed(1));

export function ClockClashScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  rounds,
  clock,
  pack,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  rounds: number;
  clock: number;
  pack: PackChoice;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<RoundResult | null>(null);
  const config = useMemo(() => ({ seats, options: { rounds, clock, pack }, timerOn, turnSeconds, soundFor }), [seats, rounds, clock, pack, timerOn, turnSeconds]);
  const game = useGame(clockRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  // Show each round's result once.
  const lastKey = s.last ? `${s.last.round}:${s.result.kind}` : null;
  const seen = useRef<string | null>(null);
  /** Clears everything that belongs to one match. */
  const newMatch = () => {
    setShown(null);
    seen.current = null;
  };
  useNewMatch(over, newMatch);
  useEffect(() => {
    if (s.last && lastKey !== seen.current) {
      seen.current = lastKey;
      setShown(s.last);
    }
  }, [s.last, lastKey]);
  useEffect(() => {
    if (!online || !shown || over) return;
    const t = setTimeout(() => setShown(null), 3500);
    return () => clearTimeout(t);
  }, [online, shown, over]);

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const shared = !online && humans.length > 1;
  const mine = online ? s.turn === online.mySeat : game.isHumanTurn;
  const canTap = !over && !shown && mine && s.result.kind === 'playing';
  const clockOf = (i: number) => (i === s.turn && game.remaining !== null && !shown ? game.remaining : s.clocks[i]!);
  const card = cardOf(s);
  const p = packOf(s);

  // Load the next few pictures early so nobody's clock runs while one downloads.
  useEffect(() => {
    for (let k = 1; k <= 4; k++) {
      const next = p.cards[s.deck[(s.pos + k) % s.deck.length]!];
      if (next?.img) new Image().src = next.img;
    }
  }, [p, s.deck, s.pos]);

  const line = over
    ? 'Game over'
    : shown
      ? `${names[shown.winner]} takes round ${shown.round + 1}`
      : mine
        ? `${shared || online ? `${names[s.turn]}, ` : ''}your clock is running`
        : `${names[s.turn]} is on the clock`;

  return (
    <main className="play theme-clockclash">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Clock Clash</h1>
      </div>
      <ul className="dm-seats cc-seats">
        {profiles.map((pr, i) => {
          const ms = clockOf(i);
          const running = !over && !shown && s.turn === i && s.alive[i];
          return (
            <li key={i} className={`dm-seat cc-seat ${running ? 'active' : ''} ${s.alive[i] ? '' : 'out'}`} style={seatStyle(pr)}>
              <span className="seat-badge small">
                <Icon id={pr.icon} size={22} />
              </span>
              <span className="dm-seat-text">
                <span className="chip-name">{pr.name}</span>
                <span className="chip-sub">
                  {s.roundWins[i] ? `${'★'.repeat(s.roundWins[i]!)} ` : ''}{s.right[i]} ✓
                </span>
                {running && <TurnTag text={turnLabel(i, seats, online?.mySeat)} />}
              </span>
              <span className={`cc-clock-box ${running ? 'running' : ''} ${s.alive[i] && ms <= 5000 ? 'low' : ''}`}>
                <span className="cc-clock-label" aria-hidden>
                  {!s.alive[i] ? 'OUT' : running ? 'ACTIVE CLOCK' : 'CLOCK'}
                </span>
                <span className={`cc-clock ${s.alive[i] && ms <= 5000 ? 'low' : ''}`} role="timer" aria-label={`${pr.name}: ${Math.ceil(ms / 1000)} seconds`}>
                  {s.alive[i] ? `${secs(ms)}s` : 'out'}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart ? () => { newMatch(); game.restart?.(); } : undefined} onExit={onExit}>
        <p className="result-sub">{profiles.map((pr, i) => `${pr.name}: ${s.roundWins[i]} rounds, ${s.right[i]} right`).join(' · ')}</p>
      </ResultPanel>

      {shown && !over ? (
        <section className="ff-card cc-card reveal" aria-live="polite">
          <p className="ff-kicker">
            Round {shown.round + 1} of {s.total} · {PACKS[shown.pack].label}
          </p>
          <p className="rm-stamp">{names[shown.winner]} wins it</p>
          <p className="cc-sub">{profiles.map((pr, i) => `${pr.name} ${shown.right[i]} right`).join(' · ')}</p>
          <p className="cc-sub">Next up: {p.label}</p>
          {!online && (
            <button className="primary" onClick={() => setShown(null)}>
              Start round {s.round + 1}
            </button>
          )}
        </section>
      ) : (
        !over && (
          <section className="ff-card cc-card">
            <p className="ff-kicker">
              Round {s.round + 1} of {s.total} · {p.label}
              {card.hint && card.hint.toLowerCase() !== p.label.toLowerCase() ? ` · ${card.hint}` : ''}
            </p>
            <p className="cc-ask">{p.ask}</p>
            {card.img ? (
              <img className="cc-pic" src={card.img} alt="Picture to name" key={atOf(s)} />
            ) : (
              <p className={`cc-prompt ${card.q.length > 40 ? 'long' : ''}`} key={atOf(s)}>
                {card.q}
              </p>
            )}
            <div className="cc-choices">
              {s.choices.map((c, i) => (
                <button key={`${atOf(s)}:${i}`} className="cc-choice" disabled={!canTap} onClick={() => game.humanMove(s.turn, { kind: 'pick', choice: i, at: atOf(s) })}>
                  {c}
                </button>
              ))}
            </div>
            {s.flash && (
              <p className={`cc-flash ${s.flash.ok ? 'ok' : 'no'}`} key={`${atOf(s)}f`}>
                {names[s.flash.seat]}: {s.flash.q ? `${s.flash.q} → ` : ''}{s.flash.answer} {s.flash.ok ? '✓ clock passes' : `✗ −${WRONG_MS / 1000}s`}
              </p>
            )}
          </section>
        )
      )}
    </main>
  );
}

import { Fragment, useMemo } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { EVENTS } from '../timecapsule/events';
import type { Era } from '../timecapsule/rules';
import { atOf, timelineRules } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'placed' || e.kind === 'bank' ? 'capture' : e.kind === 'missed' ? 'timeout' : e.kind === 'push' ? 'move' : e.kind === 'win' ? 'win' : null;
}

export function TimelineScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  turns,
  era,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  turns: number;
  era: Era;
}) {
  const names = profiles.map((p) => p.name);
  const config = useMemo(() => ({ seats, options: { turns, era }, timerOn, turnSeconds, soundFor }), [seats, turns, era, timerOn, turnSeconds]);
  const game = useGame(timelineRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const mine = !over && game.isHumanTurn && game.seat === s.turn;
  const at = atOf(s);
  const card = EVENTS[s.card]!;
  const last = s.last;
  const round = Math.min(s.turnsEach, Math.floor(s.turnsTaken / s.players) + 1);

  const note = last
    ? last.kind === 'placed'
      ? `${names[last.seat]} got it: ${EVENTS[last.card]!.y}. Pot ${last.points}.`
      : last.kind === 'banked'
        ? `${names[last.seat]} banked ${last.points}.`
        : `${names[last.seat]} missed: it was ${EVENTS[last.card]!.y}.${last.points ? ` Lost ${last.points}.` : ''}`
    : 'Place each event where it belongs in time.';

  const line = over
    ? 'Game over'
    : s.phase === 'decide'
      ? mine
        ? `Bank ${s.pot}, or push your luck for another card?`
        : `${names[s.turn]} is deciding: bank ${s.pot} or push?`
      : mine
        ? 'Where does it go? Tap a gap.'
        : `${names[s.turn]} is placing a card…`;

  return (
    <main className="play theme-timeline">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Timeline Wars</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((p, i) => (
          <li key={i} className={`dm-seat ${!over && s.turn === i ? 'active' : ''}`} style={seatStyle(p)}>
            <span className="seat-badge small">
              <Icon id={p.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">{p.name}</span>
              <span className="chip-sub">
                {s.scores[i]}
                {!over && s.turn === i && s.pot ? ` · pot ${s.pot}` : ''}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      <p className="tl-note" aria-live="polite">
        {note}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {!over && (
        <>
          {s.phase === 'place' ? (
            <section className="ff-card tl-card">
              <p className="ff-kicker">
                Round {round} of {s.turnsEach} · {card.cat} · {card.v}
              </p>
              <p className="ff-claim">{card.t}</p>
            </section>
          ) : (
            mine && (
              <div className="rm-buttons tl-decide">
                <button className="primary" onClick={() => game.humanMove(s.turn, { kind: 'bank', at })}>
                  Bank {s.pot}
                </button>
                <button className="rm-pass" onClick={() => game.humanMove(s.turn, { kind: 'push', at })}>
                  Push: another card
                </button>
              </div>
            )
          )}
          <ol className="tl-line">
            {s.line.map((ev, i) => (
              <Fragment key={ev}>
                {mine && s.phase === 'place' && (
                  <li className="tl-gap">
                    <button onClick={() => game.humanMove(s.turn, { kind: 'place', gap: i, at })}>{i === 0 ? '⬆ Before this' : '↔ Here'}</button>
                  </li>
                )}
                <li className={`tl-event ${last && last.card === ev && last.kind !== 'banked' ? (last.right ? 'new ok' : 'new no') : ''}`}>
                  <b>{EVENTS[ev]!.y}</b>
                  <span>{EVENTS[ev]!.t}</span>
                </li>
              </Fragment>
            ))}
            {mine && s.phase === 'place' && (
              <li className="tl-gap">
                <button onClick={() => game.humanMove(s.turn, { kind: 'place', gap: s.line.length, at })}>⬇ After this</button>
              </li>
            )}
          </ol>
        </>
      )}
    </main>
  );
}

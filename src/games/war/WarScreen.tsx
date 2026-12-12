import { useEffect, useMemo, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, TurnTimer, seatStyle, turnLabel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { CardBack, CardFace } from '../spades/Cards';
import { warRules, type WarLength } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'flip':
      return 'move';
    case 'war':
      return 'explosion';
    case 'battle':
      return 'capture';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

export function WarScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  length,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  length: WarLength;
}) {
  const config = useMemo(() => ({ seats, options: { length }, timerOn, turnSeconds, soundFor }), [seats, length, timerOn, turnSeconds]);
  const game = useGame(warRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const names = profiles.map((p) => p.name);
  const midRound = s.up.some((u) => u !== null) || s.wars > 0;
  // Between battles, keep the last battle's cards on the table so everyone sees who won.
  const shown = (seat: number) => (midRound ? s.up[seat] : (s.last?.flips.find((f) => f.seat === seat)?.card ?? null));
  const canFlip = game.isHumanTurn && game.seat !== null;

  // Timed games: a countdown, ticking once a second.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (s.endsAt === null || over) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [s.endsAt, over]);
  const left = s.endsAt === null ? null : Math.max(0, s.endsAt - now);
  const clockText =
    left === null
      ? `Unlimited · battle ${s.battles + 1}`
      : left > 0
        ? `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')} left · battle ${s.battles + 1}`
        : over
          ? "Time's up"
          : "Time's up: last battle!";

  const headline = over
    ? 'Game over'
    : s.wars > 0
      ? `War${s.wars > 1 ? ` ×${s.wars}` : ''}! ${s.pot.length} cards on the line`
      : !midRound && s.last
        ? `${names[s.last.winner]} takes ${s.last.size} cards${s.last.wars ? ' after a war' : ''}`
        : 'Highest card takes them all';

  return (
    <main className="play theme-war">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>War</h1>
      </div>
      <p className={`wr-count ${left !== null && left < 60_000 && !over ? 'low' : ''}`}>{clockText}</p>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className={`turn-line ${s.wars > 0 ? 'wr-war' : ''}`} aria-live="polite">
        {headline}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.piles[i]!.length}`).join(' · ')} cards</p>
      </ResultPanel>
      <ul className={`wr-table n${profiles.length}`}>
        {profiles.map((p, i) => {
          const card = shown(i);
          const won = !midRound && s.last?.winner === i;
          const out = s.piles[i]!.length === 0 && !s.contenders.includes(i);
          return (
            <li key={i} className={`wr-seat ${game.seat === i && !over ? 'active' : ''} ${won ? 'won' : ''} ${out ? 'out' : ''} ${s.wars > 0 && !s.contenders.includes(i) ? 'sitout' : ''}`} style={seatStyle(p)}>
              <span className="wr-name">
                <span className="seat-badge small">
                  <Icon id={p.icon} size={18} />
                </span>
                {p.name}
                {game.seat === i && !over && <TurnTag text={turnLabel(i, seats, online?.mySeat)} />}
              </span>
              <span className="wr-slot">{card ? <CardFace key={card} card={card} className="wr-flip" /> : <span className="wr-empty" aria-hidden />}</span>
              <span className="wr-pile" aria-label={`${s.piles[i]!.length} cards left`}>
                {s.piles[i]!.length > 0 && <CardBack />}
                <span>{out ? 'Out' : `${s.piles[i]!.length} cards`}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {!over && (
        <div className="wr-action">
          {canFlip ? (
            <button className="primary wr-btn" onClick={() => game.humanMove(game.seat!, { kind: 'flip' })}>
              {s.wars > 0 ? `${names[game.seat!]}: 3 down, flip 1` : `${names[game.seat!]}: flip`}
            </button>
          ) : (
            <p className="note">{names[game.seat!]} is flipping…</p>
          )}
        </div>
      )}
    </main>
  );
}

import { useEffect, useMemo, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { FREE, LETTERS, bingoRules, isMarked, letterOf, needs, winningSquares, type BingoPattern } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'call' ? 'move' : e.kind === 'win' ? 'win' : null;
}

const PATTERN_NAME: Record<BingoPattern, string> = { line: 'a line', corners: 'the four corners', full: 'the full card' };

export function BingoScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  pattern,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  pattern: BingoPattern;
}) {
  const config = useMemo(() => ({ seats, options: { pattern }, timerOn, turnSeconds, soundFor }), [seats, pattern, timerOn, turnSeconds]);
  const game = useGame(bingoRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const names = profiles.map((p) => p.name);
  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const home: Seat = online ? online.mySeat : (humans[0] ?? 0);
  const [viewer, setViewer] = useState<Seat>(home);
  // On a shared screen, show the card of whoever is calling.
  useEffect(() => {
    if (!online && game.isHumanTurn && game.seat !== null) setViewer(game.seat);
  }, [online, game.isHumanTurn, game.seat]);

  const card = s.cards[viewer]!;
  const ball = s.called[s.called.length - 1];
  const won = new Set(over ? winningSquares(card, s.called, s.pattern) : []);
  const mine = game.isHumanTurn && game.seat !== null;
  const recent = s.called.slice(-9, -1).reverse();

  return (
    <main className="play theme-bingo">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Bingo</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((p, i) => {
          const n = needs(s.cards[i]!, s.called, s.pattern);
          return (
            <li key={i} className={`dm-seat bg-seat ${s.turn === i && !over ? 'active' : ''} ${viewer === i ? 'viewing' : ''}`} style={seatStyle(p)}>
              <button className="bg-seat-btn" onClick={() => setViewer(i)} aria-pressed={viewer === i} aria-label={`Show ${p.name}'s card`}>
                <span className="seat-badge small">
                  <Icon id={p.icon} size={18} />
                </span>
                <span className="dm-seat-text">
                  <span className="chip-name">{p.name}</span>
                  <span className="chip-sub">{n === 0 ? 'BINGO!' : `needs ${n}`}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over ? 'Bingo!' : mine ? `${names[game.seat!]}, you're calling` : `${names[s.turn]} is calling…`}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">
          {s.called.length} balls called · winning pattern: {PATTERN_NAME[s.pattern]}
        </p>
      </ResultPanel>

      <section className="bg-caller">
        <div className={`bg-ball ${ball ? '' : 'empty'}`} key={ball ?? 0} aria-live="polite" aria-label={ball ? `${letterOf(ball)} ${ball}` : 'No ball yet'}>
          {ball ? (
            <>
              <span>{letterOf(ball)}</span>
              {ball}
            </>
          ) : (
            '?'
          )}
        </div>
        <div className="bg-recent" aria-label="Earlier balls">
          {recent.map((n) => (
            <span key={n}>
              {letterOf(n)}
              {n}
            </span>
          ))}
        </div>
        {mine && !over && (
          <button className="primary bg-call" onClick={() => game.humanMove(game.seat!, { kind: 'call' })}>
            Call
          </button>
        )}
      </section>

      <section className="bg-card" style={seatStyle(profiles[viewer]!)} aria-label={`${names[viewer]}'s card. Goal: ${PATTERN_NAME[s.pattern]}`}>
        <p className="bg-owner">
          {viewer === home && (online || humans.length === 1) ? 'Your card' : `${names[viewer]}'s card`} · get {PATTERN_NAME[s.pattern]}
        </p>
        <div className="bg-grid">
          {[...LETTERS].map((l) => (
            <span key={l} className="bg-head">
              {l}
            </span>
          ))}
          {card.map((n, i) => (
            <span key={i} className={`bg-sq ${isMarked(s.called, n) ? 'on' : ''} ${n === ball ? 'new' : ''} ${won.has(i) ? 'won' : ''}`}>
              {n === FREE ? 'FREE' : n}
            </span>
          ))}
        </div>
      </section>
    </main>
  );
}

import { useEffect, useMemo, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle, TurnTag, turnLabel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { FREE, LETTERS, bingoRules, canClaim, isMarked, letterOf, needs, winningSquares, type BingoPattern, type Daub } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'call' ? 'move' : e.kind === 'false-bingo' ? 'timeout' : e.kind === 'win' ? 'win' : null;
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
  daub,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  pattern: BingoPattern;
  daub: Daub;
}) {
  const config = useMemo(() => ({ seats, options: { pattern, daub }, timerOn, turnSeconds, soundFor }), [seats, pattern, daub, timerOn, turnSeconds]);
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

  const self = s.daub === 'self';
  // Marking it yourself, each card's marks live on this device: a visual aid, the win is checked against the called balls.
  const [marks, setMarks] = useState<Record<number, number[]>>({});
  // A new game deals new cards: clear the marks. Online every update is a fresh copy, so compare the numbers.
  const deal = s.cards.map((c) => c.join(',')).join('|');
  useEffect(() => setMarks({}), [deal]);
  const marked = (seat: Seat, n: number) => (self ? n === FREE || (marks[seat] ?? []).includes(n) : isMarked(s.called, n));
  const isHuman = (i: Seat) => (online ? i === online.mySeat : seats[i]?.kind === 'human');
  const toggle = (seat: Seat, n: number) => {
    if (!self || over || n === FREE || !s.called.includes(n) || !isHuman(seat)) return;
    setMarks((m) => {
      const cur = m[seat] ?? [];
      return { ...m, [seat]: cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n] };
    });
  };
  const lastFalse = game.session.lastEvents.find((e) => e.kind === 'false-bingo');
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
          const sub = self ? (s.falseAt[i] === s.called.length ? 'false Bingo! sits out' : seats[i]?.kind === 'computer' ? 'checks on its turn' : online && i !== online.mySeat ? 'marking…' : `${(marks[i] ?? []).length} marked`) : n === 0 ? 'BINGO!' : `needs ${n}`;
          return (
            <li key={i} className={`dm-seat bg-seat ${s.turn === i && !over ? 'active' : ''} ${viewer === i ? 'viewing' : ''}`} style={seatStyle(p)}>
              <button className="bg-seat-btn" onClick={() => setViewer(i)} aria-pressed={viewer === i} aria-label={`Show ${p.name}'s card`}>
                <span className="seat-badge small">
                  <Icon id={p.icon} size={18} />
                </span>
                <span className="dm-seat-text">
                  <span className="chip-name">{p.name}</span>
                  <span className="chip-sub">{over || !self ? (n === 0 ? 'BINGO!' : `needs ${n}`) : sub}</span>
                  {s.turn === i && !over && <TurnTag text={turnLabel(i, seats, online?.mySeat)} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over
          ? 'Bingo!'
          : lastFalse && lastFalse.seat !== undefined
            ? `${names[lastFalse.seat]} called a false Bingo! Sits out until the next ball.`
            : mine
              ? `${names[game.seat!]}, you're calling`
              : `${names[s.turn]} is calling…`}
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
          <button className="primary bg-call" onClick={() => game.humanMove(game.seat!, { kind: 'call', at: s.called.length })}>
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
          {card.map((n, i) =>
            self && isHuman(viewer) && !over ? (
              <button key={i} className={`bg-sq ${marked(viewer, n) ? 'on' : ''} ${n === ball ? 'new' : ''}`} onClick={() => toggle(viewer, n)} aria-pressed={marked(viewer, n)}>
                {n === FREE ? 'FREE' : n}
              </button>
            ) : (
              <span key={i} className={`bg-sq ${marked(viewer, n) || (over && isMarked(s.called, n)) ? 'on' : ''} ${n === ball ? 'new' : ''} ${won.has(i) ? 'won' : ''}`}>
                {n === FREE ? 'FREE' : n}
              </span>
            ),
          )}
        </div>
        {self && isHuman(viewer) && !over && (
          <button className="primary bg-bingo" disabled={!canClaim(s, viewer)} onClick={() => game.humanMove(viewer, { kind: 'bingo' })}>
            {canClaim(s, viewer) ? 'BINGO!' : 'Sit out until the next ball'}
          </button>
        )}
        {self && !over && <p className="bg-hint">Tap called numbers to mark them. Only called numbers can be marked.</p>}
      </section>
    </main>
  );
}

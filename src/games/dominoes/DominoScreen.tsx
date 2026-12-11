import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import { isMuted, type SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { dominoRules, ends, legalMoves, pips, teamOf, type End, type Tile } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'play':
      return e.slam ? 'explosion' : 'move';
    case 'pass':
      return 'timeout';
    case 'hand':
      return 'capture';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

const DOTS: Record<number, number[]> = { 0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

function Half({ n }: { n: number }) {
  return (
    <span className="dm-half">
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={DOTS[n]!.includes(i) ? 'dot' : ''} />
      ))}
    </span>
  );
}

export function Domino({ a, b, hidden = false, className = '' }: { a?: number; b?: number; hidden?: boolean; className?: string }) {
  if (hidden) return <span className={`dm-tile back ${className}`} aria-hidden />;
  return (
    <span className={`dm-tile ${a === b ? 'double' : ''} ${className}`} role="img" aria-label={`${a} and ${b}`}>
      <Half n={a!} />
      <span className="dm-bar" />
      <Half n={b!} />
    </span>
  );
}

export function DominoScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  target,
  partners = false,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  target: number;
  partners?: boolean;
}) {
  const [curtainFor, setCurtainFor] = useState<Seat | null>(null);
  const config = useMemo(() => ({ seats, options: { target, partners }, timerOn, turnSeconds, soundFor }), [seats, target, partners, timerOn, turnSeconds]);
  const game = useGame(dominoRules, config, curtainFor !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const names = profiles.map((p) => p.name);
  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  // Several people on one screen take turns behind a pass-the-device curtain.
  const shared = !online && humans.length > 1;
  const [viewer, setViewer] = useState<Seat>(online ? online.mySeat : (humans[0] ?? 0));
  const lastViewer = useRef<Seat | null>(shared ? null : viewer);
  useEffect(() => {
    if (online || !game.isHumanTurn || game.seat === null) return;
    if (game.seat !== lastViewer.current) {
      if (shared) setCurtainFor(game.seat);
      else {
        setViewer(game.seat);
        lastViewer.current = game.seat;
      }
    }
  }, [game.isHumanTurn, game.seat, shared, online]);

  const myTurn = game.isHumanTurn && game.seat === viewer && curtainFor === null;
  const moves = myTurn ? legalMoves(s, viewer) : [];
  const [picked, setPicked] = useState<Tile | null>(null);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    setPicked(null);
    setArmed(false);
  }, [s.turn, s.line.length, s.handNo, viewer]);
  const slamsLeft = s.slams?.[viewer] ?? 0;
  const play = (tile: Tile, end: End) => {
    setPicked(null);
    game.humanMove(viewer, armed && slamsLeft > 0 ? { tile, end, slam: true } : { tile, end });
  };
  const choose = (tile: Tile) => {
    const options = moves.filter((m) => m.tile === tile);
    if (options.length === 1) play(tile, options[0]!.end);
    else if (options.length > 1) setPicked(picked === tile ? null : tile);
  };
  const open = ends(s);
  const hand = s.hands[viewer] ?? [];
  const hideHand = curtainFor !== null || (shared && lastViewer.current === null);

  const ev = game.session.lastEvents;
  // A slam shakes the table on every screen, and buzzes phones that can.
  const slammer = ev.find((e) => e.kind === 'play' && e.slam);
  const [shakeId, setShakeId] = useState(0);
  useEffect(() => {
    if (!slammer) return;
    setShakeId((n) => n + 1);
    if (!isMuted()) navigator.vibrate?.([70, 40, 140]);
  }, [ev, slammer]);
  const passed = ev.filter((e) => e.kind === 'pass').map((e) => names[e.seat as number]);
  const drew = ev.filter((e) => e.kind === 'draw').length;
  const lh = s.lastHand;
  const showHand = lh && lh.handNo === s.handNo - 1 && s.line.length === 0;
  const line = over
    ? 'Game over'
    : curtainFor !== null
      ? `Pass the device to ${names[curtainFor]}`
      : myTurn
        ? s.mustOpen
          ? `${names[viewer]}, open with the ${pips(s.mustOpen).join('–')}`
          : picked
            ? 'Which end?'
            : `${names[viewer]}, tap a tile to play`
        : `${names[s.turn]}'s turn`;

  return (
    <main className="play theme-dominoes">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Dominoes</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((p, i) => (
          <li key={i} className={`dm-seat ${s.turn === i && !over ? 'active' : ''}`} style={seatStyle(p)}>
            <span className="seat-badge small">
              <Icon id={p.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">{p.name}</span>
              <span className="chip-sub">
                {s.hands[i]!.length} {s.hands[i]!.length === 1 ? 'tile' : 'tiles'} · {s.wins[i]} of {s.target} won
              </span>
            </span>
          </li>
        ))}
      </ul>
      {s.partners && (
        <p className="dm-teams">
          Partners: {names[0]} & {names[2]} vs {names[1]} & {names[3]}
        </p>
      )}
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      {slammer && <p className="dm-slam-note">{names[slammer.seat as number]} slams it down!</p>}
      {(passed.length > 0 || drew > 0) && !over && (
        <p className="dm-note">
          {[passed.length ? `${[...new Set(passed)].join(', ')} passed.` : '', drew ? `${drew} drawn from the boneyard.` : ''].filter(Boolean).join(' ')}
        </p>
      )}
      {showHand && !over && (
        <p className="dm-handover">
          Hand {lh.handNo}: {lh.winner === null ? 'blocked, tied on pips. No one wins it.' : `${s.partners ? teamOf(s, lh.winner).map((i) => names[i]).join(' & ') + ' win' : names[lh.winner] + ' wins'}${lh.blocked ? ' on the block (lowest pips)' : ' — domino!'}`}
        </p>
      )}
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.wins[i]}`).join(' · ')} hands</p>
      </ResultPanel>

      <section key={shakeId} className={`dm-table ${shakeId ? 'slam' : ''}`} aria-label="The line of play">
        {s.line.length === 0 ? (
          <p className="note">The table is empty.</p>
        ) : (
          <div className="dm-line">
            {s.line.map((t, i) => (
              <Domino key={t.tile} a={t.a} b={t.b} className={i === 0 || i === s.line.length - 1 ? 'end' : ''} />
            ))}
          </div>
        )}
        <p className="dm-meta">
          {open ? `Open ends: ${open[0]} and ${open[1]}` : ''}
          {s.boneyard.length > 0 ? ` · Boneyard ${s.boneyard.length}` : ''}
        </p>
      </section>

      {picked && open && (
        <div className="dm-ends">
          <button className="primary" onClick={() => play(picked, 'L')}>
            Left end ({open[0]})
          </button>
          <button className="primary" onClick={() => play(picked, 'R')}>
            Right end ({open[1]})
          </button>
        </div>
      )}

      {myTurn && slamsLeft > 0 && moves.length > 0 && (
        <button className={`dm-slam ${armed ? 'on' : ''}`} aria-pressed={armed} onClick={() => setArmed(!armed)}>
          {armed ? 'Slam ready: tap your tile!' : `Slam it · ${slamsLeft} left`}
        </button>
      )}

      {curtainFor !== null && (
        <section className="sk-card sp-curtain">
          <h2>Pass the device to {names[curtainFor]}</h2>
          <p>Everyone else, look away from the screen.</p>
          <button
            className="primary"
            onClick={() => {
              setViewer(curtainFor);
              lastViewer.current = curtainFor;
              setCurtainFor(null);
            }}
          >
            I'm {names[curtainFor]} — show my tiles
          </button>
        </section>
      )}

      {!hideHand && (
        <section className="dm-mine">
          <h2 className="gf-h">
            {shared || online ? `${names[viewer]}'s tiles` : 'Your tiles'} · {hand.length}
          </h2>
          <div className="dm-hand">
            {hand.map((t) => {
              const can = moves.some((m) => m.tile === t);
              const [a, b] = pips(t);
              return (
                <button key={t} className={`dm-pick ${can ? 'legal' : ''} ${picked === t ? 'up' : ''}`} disabled={!can} onClick={() => choose(t)} aria-label={`Play ${a} and ${b}`}>
                  <Domino a={a} b={b} />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}

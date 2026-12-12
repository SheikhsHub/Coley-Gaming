import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import { isMuted, type SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { dominoRules, ends, legalMoves, pips, teamOf, type DominoState, type End, type Tile } from './rules';
import { columnsFor, layoutLine } from './layout';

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

/** Pip cells (3×3, row by row) for a half on a standing tile; a lying tile turns them so sixes run along it. */
const DOTS: Record<number, number[]> = { 0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const turned = (i: number) => (i % 3) * 3 + Math.floor(i / 3);

function Half({ n, lying }: { n: number; lying: boolean }) {
  const cells = lying ? DOTS[n]!.map(turned) : DOTS[n]!;
  return (
    <span className="dm-half">
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={cells.includes(i) ? 'dot' : ''} />
      ))}
    </span>
  );
}

/** A tile: standing (halves top and bottom) by default, or lying (left and right). */
export function Domino({ a, b, hidden = false, lying = false, className = '', style }: { a?: number; b?: number; hidden?: boolean; lying?: boolean; className?: string; style?: CSSProperties }) {
  if (hidden) return <span className={`dm-tile back ${lying ? 'lying' : ''} ${className}`} style={style} aria-hidden />;
  return (
    <span className={`dm-tile ${lying ? 'lying' : ''} ${a === b ? 'double' : ''} ${className}`} style={style} role="img" aria-label={`${a} and ${b}`}>
      <Half n={a!} lying={lying} />
      <span className="dm-bar" />
      <Half n={b!} lying={lying} />
    </span>
  );
}

/** Width of an element, kept up to date. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/**
 * The line of play as one chain bending back across the felt. When a tile is
 * picked, only its legal ends light up; tapping one plays there.
 */
function Table({ s, legalEnds, onEnd, impact }: { s: DominoState; legalEnds: End[]; onEnd: (e: End) => void; impact: string | null }) {
  const [ref, px] = useWidth<HTMLDivElement>();
  const cols = columnsFor(px || 320);
  const unit = (px || 320) / cols;
  const { tiles, height } = useMemo(() => layoutLine(s.line, s.leftPlays ?? 0, cols), [s.line, s.leftPlays, cols]);
  const open = ends(s);
  const endsOf = (i: number): End[] => (tiles.length === 1 ? ['L', 'R'] : i === 0 ? ['L'] : i === tiles.length - 1 ? ['R'] : []);
  return (
    <div ref={ref} className="dm-chain" style={{ height: Math.max(height, 2) * unit }}>
      {tiles.map((t, i) => {
        const here = endsOf(i).filter((e) => legalEnds.includes(e));
        const style = { left: t.x * unit, top: t.y * unit, width: t.w * unit, height: t.h * unit } as CSSProperties;
        return (
          <span key={t.tile} className="dm-at" style={style}>
            <Domino a={t.first} b={t.second} lying={!t.vertical} className={`${here.length ? 'target' : ''} ${impact === t.tile ? 'impact' : ''}`} />
            {here.map((e) => (
              <button key={e} className={`dm-endpick ${e} ${here.length > 1 ? 'pair' : ''}`} onClick={() => onEnd(e)} aria-label={`Play on the ${e === 'L' ? 'left' : 'right'} end (${open?.[e === 'L' ? 0 : 1]})`}>
                {e === 'L' ? 'Left' : 'Right'}
              </button>
            ))}
          </span>
        );
      })}
    </div>
  );
}

/** A player around the table: name, a gold "Your turn"/"Active" label when it's theirs, tiles as backs and a count. */
function SeatPanel({ spot, name, count, wins, target, slams, active, label, style, icon }: { spot: 'top' | 'left' | 'right' | 'me'; name: string; count: number; wins: number; target: number; slams: number; active: boolean; label: string; style: CSSProperties; icon: PlayerProfile['icon'] }) {
  return (
    <div className={`dm-seatpanel ${spot} ${active ? 'active' : ''}`} style={style} aria-current={active ? 'step' : undefined}>
      <span className="dm-who">
        <span className="seat-badge small">
          <Icon id={icon} size={16} />
        </span>
        <span className="chip-name">{name}</span>
        {active && <span className="chip-turn">{label}</span>}
      </span>
      {spot !== 'me' && (
        <span className="dm-backs" aria-label={`${count} ${count === 1 ? 'tile' : 'tiles'}, hidden`}>
          {Array.from({ length: Math.min(count, 7) }, (_, i) => (
            <Domino key={i} hidden />
          ))}
          {count > 7 && <span className="dm-more">+{count - 7}</span>}
        </span>
      )}
      <span className="chip-sub">
        {spot !== 'me' ? `${count} ${count === 1 ? 'tile' : 'tiles'} · ` : ''}
        {wins} of {target} hands · {slams} {slams === 1 ? 'slam' : 'slams'} left
      </span>
    </div>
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
  // Pick a tile first; then its legal ends light up and the player chooses one (never automatic).
  const choose = (tile: Tile) => {
    if (moves.some((m) => m.tile === tile)) setPicked(picked === tile ? null : tile);
  };
  const legalEnds: End[] = picked ? moves.filter((m) => m.tile === picked).map((m) => m.end) : [];
  const open = ends(s);
  const hand = s.hands[viewer] ?? [];
  const hideHand = curtainFor !== null || (shared && lastViewer.current === null);

  // Concealed opponents sit around the table edges, in turn order from the viewer.
  const SPOTS: Record<number, ('top' | 'left' | 'right')[]> = { 2: ['top'], 3: ['left', 'right'], 4: ['left', 'top', 'right'] };
  const opponents = (SPOTS[profiles.length] ?? []).map((spot, k) => ({ seat: (viewer + 1 + k) % profiles.length, spot }));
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

      <section key={shakeId} className={`dm-felt n${profiles.length} ${shakeId ? 'slam' : ''}`} aria-label="The table">
        {opponents.map(({ seat, spot }) => (
          <SeatPanel key={seat} spot={spot} name={names[seat]!} count={s.hands[seat]!.length} wins={s.wins[seat]!} target={s.target} slams={s.slams?.[seat] ?? 0} active={!over && s.turn === seat} label="Active" style={seatStyle(profiles[seat]!)} icon={profiles[seat]!.icon} />
        ))}
        <div className="dm-table" aria-label="The line of play">
          {s.line.length === 0 ? <p className="note">{picked ? 'Tap Play below to open.' : 'The table is empty.'}</p> : <Table s={s} legalEnds={legalEnds} onEnd={(e) => picked && play(picked, e)} impact={slammer ? (slammer.tile as string) : null} />}
          <p className="dm-meta">
            {open ? `Left end ${open[0]} · right end ${open[1]}` : ''}
            {s.boneyard.length > 0 ? ` · Boneyard ${s.boneyard.length}` : ''}
          </p>
        </div>
      </section>

      {picked && (
        <div className="dm-ends" role="group" aria-label="Where to play">
          {!open ? (
            <button className="primary" onClick={() => play(picked, 'R')}>
              Play {pips(picked).join('–')}
            </button>
          ) : (
            (['L', 'R'] as const)
              .filter((e) => legalEnds.includes(e))
              .map((e) => (
                <button key={e} className="primary" onClick={() => play(picked, e)}>
                  {e === 'L' ? `Left end · ${open[0]}` : `Right end · ${open[1]}`}
                </button>
              ))
          )}
          <button className="secondary" onClick={() => setPicked(null)}>
            Cancel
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
          <SeatPanel spot="me" name={shared || online ? `${names[viewer]}'s tiles` : 'Your tiles'} count={hand.length} wins={s.wins[viewer]!} target={s.target} slams={slamsLeft} active={!over && s.turn === viewer} label={myTurn ? 'Your turn' : 'Active'} style={seatStyle(profiles[viewer]!)} icon={profiles[viewer]!.icon} />
          <div className="dm-hand">
            {hand.map((t) => {
              const can = moves.some((m) => m.tile === t);
              const [a, b] = pips(t);
              return (
                <button key={t} className={`dm-pick ${can ? 'legal' : ''} ${picked === t ? 'up' : ''}`} disabled={!can} aria-pressed={picked === t} onClick={() => choose(t)} aria-label={`${picked === t ? 'Selected: ' : 'Pick '}${a} and ${b}`}>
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

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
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

/** Open-end markers: left is sky blue, right is amber, on the felt and in the hand. */
const END_NAME: Record<End, string> = { L: 'Left', R: 'Right' };

/**
 * The line of play as one chain bending back across the felt, with a dashed
 * slot and a label at each open end. When a picked tile fits an end, that
 * end's slot lights up and tapping it plays there.
 */
function Table({ s, legalEnds, onEnd, impact, lastTile }: {
  s: DominoState; legalEnds: End[]; onEnd: (e: End) => void; impact: string | null; lastTile: Tile | undefined;
}) {
  const [ref, px] = useWidth<HTMLDivElement>();
  const cols = columnsFor(px || 320);
  const unit = (px || 320) / cols;
  const { tiles, height } = useMemo(() => layoutLine(s.line, s.leftPlays ?? 0, cols), [s.line, s.leftPlays, cols]);
  const open = ends(s);
  const pad = 2.2; // room above and below the chain for the end labels
  useLayoutEffect(() => {
    const chain = ref.current;
    const viewport = chain?.parentElement;
    const latest = tiles.find((tile) => tile.tile === lastTile);
    if (!chain || !viewport || !latest || viewport.scrollHeight <= viewport.clientHeight) return;
    const top = chain.offsetTop + (latest.y + pad - 0.5) * unit;
    const bottom = top + (latest.h + 1) * unit;
    if (top < viewport.scrollTop) viewport.scrollTop = Math.max(0, top);
    else if (bottom > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = bottom - viewport.clientHeight;
  }, [ref, tiles, unit, lastTile]);
  // Where each open end's slot goes: one unit beyond the end tile, in the direction the chain runs there.
  const slot = (e: End) => {
    const t = e === 'L' ? tiles[0]! : tiles[tiles.length - 1]!;
    const n = tiles.length > 1 ? (e === 'L' ? tiles[1]! : tiles[tiles.length - 2]!) : null;
    const cx = t.x + t.w / 2;
    const cy = t.y + t.h / 2;
    let dx = e === 'L' ? -1 : 1;
    let dy = 0;
    const val = open ? open[e === 'L' ? 0 : 1] : null;
    const [h0, h1] = t.halves;
    if (h0.v !== h1.v && (h0.v === val || h1.v === val)) {
      // The open half shows which way the chain continues from this tile.
      const [o, q] = h0.v === val ? [h0, h1] : [h1, h0];
      [dx, dy] = [Math.sign(o.x - q.x), Math.sign(o.y - q.y)];
    } else if (n) {
      const ddx = cx - (n.x + n.w / 2);
      const ddy = cy - (n.y + n.h / 2);
      if (Math.abs(ddy) > Math.abs(ddx) + 0.01) [dx, dy] = [0, Math.sign(ddy)];
      else [dx, dy] = [Math.sign(ddx) || dx, 0];
    }
    let x = dx ? (dx > 0 ? t.x + t.w : t.x - 1) : cx - 0.5;
    let y = dy ? (dy > 0 ? t.y + t.h : t.y - 1) : cy - 0.5;
    // No room beside the end tile: the slot turns the corner the way that arm winds (left up, right down).
    if (x < 0 || x > cols - 1) {
      x = Math.max(0, Math.min(cols - 1, cx - 0.5));
      y = e === 'L' ? t.y - 1 : t.y + t.h;
    }
    return { x, y };
  };
  return (
    <div ref={ref} className="dm-chain" style={{ height: (Math.max(height, 1) + pad * 2) * unit }}>
      {tiles.map((t) => {
        const style = { left: t.x * unit, top: (t.y + pad) * unit, width: t.w * unit, height: t.h * unit } as CSSProperties;
        return (
          <span key={t.tile} className="dm-at" style={style}>
            <Domino a={t.first} b={t.second} lying={!t.vertical} className={impact === t.tile ? 'impact' : ''} />
          </span>
        );
      })}
      {open &&
        (['L', 'R'] as const).map((e) => {
          const { x, y } = slot(e);
          const v = open[e === 'L' ? 0 : 1];
          const legal = legalEnds.includes(e);
          const picking = legalEnds.length > 0;
          const top = (y + pad) * unit;
          const pillW = 104;
          const pillLeft = Math.max(0, Math.min((px || 320) - pillW, (x + 0.5) * unit - pillW / 2));
          const above = e === 'L';
          return (
            <span key={e} className={`dm-end ${e} ${legal ? 'legal' : ''} ${picking && !legal ? 'dim' : ''}`}>
              {legal ? (
                <button className="dm-endpick dm-slot" style={{ left: x * unit, top, width: unit, height: unit }} onClick={() => onEnd(e)} aria-label={`Play on the ${END_NAME[e].toLowerCase()} end (${v})`}>
                  {v}
                </button>
              ) : (
                <span className="dm-slot" style={{ left: x * unit, top, width: unit, height: unit }} aria-hidden>
                  {v}
                </span>
              )}
              {legal && (
                <span className="dm-endlabel" style={{ left: pillLeft, width: pillW, top: above ? top - unit * 1.3 : top + unit * 1.55 }}>
                  <b>{e === 'L' ? `← Left · ${v}` : `Right · ${v} →`}</b>
                </span>
              )}
            </span>
          );
        })}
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

  // Opponents, in turn order from the viewer, appear only as a name and a tile count.
  const opponents = profiles.map((_, k) => (viewer + 1 + k) % profiles.length).filter((seat) => seat !== viewer);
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

  // "Last played" comes from the real play events, cleared when a new hand starts.
  const [last, setLast] = useState<{ seat: number; tile: Tile } | null>(null);
  useEffect(() => {
    const p = [...ev].reverse().find((e) => e.kind === 'play');
    if (p) setLast({ seat: p.seat as number, tile: p.tile as Tile });
  }, [ev]);
  useEffect(() => {
    if (s.line.length === 0) setLast(null);
  }, [s.line.length]);

  const playable = hand.filter((t) => moves.some((m) => m.tile === t)).length;
  const score = s.partners ? `Us ${s.wins[viewer]} · Them ${s.wins[(viewer + 1) % 4]}` : `You ${s.wins[viewer]} of ${s.target}`;
  const pickedPips = picked ? pips(picked) : null;
  const fits = !picked ? '' : !open ? 'opens the table' : legalEnds.length === 2 ? 'fits both ends' : legalEnds[0] === 'L' ? 'fits the left end' : 'fits the right end';

  return (
    <main className="play theme-dominoes dm-page">
      <div className="play-bar dm-topbar">
        <button className="dm-leave" onClick={onExit}>
          ‹ Leave
        </button>
        <h1>Dominoes</h1>
      </div>
      <div className="dm-chips" role="list" aria-label="Players">
        <span className="dm-chip score" role="listitem" title={s.partners ? `Partners: ${names[0]} & ${names[2]} vs ${names[1]} & ${names[3]}` : undefined}>
          {score}
        </span>
        <span role="listitem" className={`dm-chip turn ${myTurn ? 'mine' : ''}`}>
          {over ? 'Game over' : myTurn ? '▶ Your turn' : curtainFor !== null ? 'Passing…' : `▶ ${names[s.turn]}'s turn`}
        </span>
        {opponents.map((seat) => (
          <span key={seat} role="listitem" className={`dm-chip ${!over && s.turn === seat ? 'active' : ''}`} style={seatStyle(profiles[seat]!)} aria-label={`${names[seat]}: ${s.hands[seat]!.length} tiles, hidden · ${s.wins[seat]} of ${s.target} hands · ${s.slams?.[seat] ?? 0} slams left`}>
            {names[seat]} · {s.hands[seat]!.length}
          </span>
        ))}
      </div>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line dm-line" aria-live="polite">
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

      <section key={shakeId} className={`dm-felt ${shakeId ? 'slam' : ''}`} aria-label="The table">
        <div className="dm-felthead">
          <span className="dm-feltlabel">Blue felt · First to {s.target}</span>
          {open && (
            <span className="dm-endpill" aria-label={`Open ends: left ${open[0]}, right ${open[1]}`}>
              <i className="L" /> {open[0]} <b>|</b> <i className="R" /> {open[1]}
            </span>
          )}
        </div>
        <div className="dm-table" role="region" aria-label="The line of play" tabIndex={s.line.length ? 0 : undefined}>
          {s.line.length === 0 ? <p className="note">{picked ? 'Tap Play below to open.' : 'The table is empty.'}</p> : <Table s={s} legalEnds={legalEnds} onEnd={(e) => picked && play(picked, e)} lastTile={last?.tile} impact={slammer ? (slammer.tile as string) : null} />}
        </div>
        <div className="dm-feltfoot">
          <span>{last ? `Last played: ${names[last.seat]} · ${pips(last.tile).join('-')}` : 'No tiles played yet'}</span>
          <span>
            {s.line.length} {s.line.length === 1 ? 'tile' : 'tiles'} on felt
            {s.boneyard.length > 0 ? ` · Boneyard ${s.boneyard.length}` : ''}
          </span>
        </div>
      </section>

      {picked && pickedPips && (
        <div className="dm-place" role="group" aria-label="Where to play">
          <div className="dm-placehead">
            <span className="dm-placeeyebrow">
              Tile {pickedPips.join('-')} {fits}
            </span>
            <span className="dm-placetitle">{open ? 'Choose where to play' : 'Open the table'}</span>
          </div>
          <div className="dm-placebtns">
            {!open ? (
              <button className="dm-playbtn open" onClick={() => play(picked, 'R')}>
                Play {pickedPips.join('–')}
              </button>
            ) : (
              (['L', 'R'] as const)
                .filter((e) => legalEnds.includes(e))
                .map((e) => (
                  <button key={e} className={`dm-playbtn ${e}`} onClick={() => play(picked, e)}>
                    {e === 'L' ? `← Play Left (${open[0]})` : `Play Right (${open[1]}) →`}
                  </button>
                ))
            )}
          </div>
        </div>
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
        <section className="dm-mine dm-dock" aria-label={shared || online ? `${names[viewer]}'s tiles` : 'Your tiles'}>
          <div className="dm-dockhead">
            <div className="dm-dockmeta">
              <span className="dm-docktitle">
                <span aria-hidden>🔒</span> {shared || online ? `${names[viewer]}'s hand` : 'Your hand'} · Private
              </span>
              <span className="dm-dockcount">
                {hand.length} {hand.length === 1 ? 'tile' : 'tiles'}
                {myTurn ? ` · ${playable} playable` : ''} · {slamsLeft} {slamsLeft === 1 ? 'slam' : 'slams'} left
              </span>
            </div>
            {myTurn && slamsLeft > 0 && moves.length > 0 && (
              <button className={`dm-slam ${armed ? 'on' : ''}`} aria-pressed={armed} onClick={() => setArmed(!armed)}>
                {armed ? 'Slam ready!' : `Slam · ${slamsLeft}`}
              </button>
            )}
          </div>
          <div className="dm-hand">
            {hand.map((t) => {
              const can = moves.some((m) => m.tile === t);
              const [a, b] = pips(t);
              const fitsL = can && moves.some((m) => m.tile === t && m.end === 'L') && !!open;
              const fitsR = can && moves.some((m) => m.tile === t && m.end === 'R') && !!open;
              return (
                <button key={t} className={`dm-pick ${can ? 'legal' : ''} ${myTurn && !can ? 'dead' : ''} ${picked === t ? 'up' : ''}`} disabled={!can} aria-pressed={picked === t} onClick={() => choose(t)} aria-label={`${picked === t ? 'Selected: ' : 'Pick '}${a} and ${b}`}>
                  <span className="dm-fitdots" aria-hidden>
                    {fitsL && <i className="L" />}
                    {fitsR && <i className="R" />}
                  </span>
                  {picked === t && <span className="dm-picklabel">{a}-{b}</span>}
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

/**
 * Chess, head to head. The board is the screen: opponent's name and a small
 * clock on top, the board in the middle, your own big clock under your thumb.
 * After every move you tap your clock to pass the turn.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel } from '../../ui/GameChrome';
import { haptic } from '../../ui/feedback';
import type { SoundName } from '../../ui/sound';
import type { PlayerProfile } from '../../ui/players';
import { useGame, type OnlineHandle } from '../../online/useGame';
import type { ChessMode } from '../options';
import { BOARDS, PIECE_COLOURS, boardOf, pieceOf } from './palette';
import { loadLook, saveLook, type ChessLook } from './looks';
import { carryOver, chessRules, colourAllowed, sideOf, timeLeftMs, type ChessCarry, type ChessMove, type ChessOptions, type ChessState, type Pair, type Promotion } from './rules';
import '../experienced.css';

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
// \uFE0E asks for the plain text glyph, so phones never swap in a colour emoji that ignores the piece colour.
const GLYPHS = { p: '♟\uFE0E', n: '♞\uFE0E', b: '♝\uFE0E', r: '♜\uFE0E', q: '♛\uFE0E', k: '♚\uFE0E' } as const;
const PROMOTIONS: Promotion[] = ['q', 'r', 'b', 'n'];
const PROMOTION_MS = 1000;

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'mate': return 'win';
    case 'promotion': return 'promotion';
    case 'capture': return 'capture';
    case 'check': return 'good';
    case 'tap': return 'close';
    case 'flag': return 'timeout';
    case 'move': return 'move';
    default: return null;
  }
}

export function clockText(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const isChessState = (s: ChessState | null | undefined): s is ChessState => !!s && typeof s.fen === 'string';

export function ChessScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  mode,
  minutes,
  onExit,
  online,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  mode: ChessMode;
  minutes: number;
  onExit: () => void;
  online?: OnlineHandle;
}) {
  // One options object for the whole screen: Play again on this device carries the last result into it.
  const options = useMemo<ChessOptions>(
    () => ({ mode, minutes, computers: seats.map((s) => s.kind === 'computer'), previous: null as ChessCarry | null }),
    [mode, minutes, seats],
  );
  const config = useMemo(() => ({ seats, options, timerOn, turnSeconds, soundFor }), [seats, options, timerOn, turnSeconds]);
  const game = useGame(chessRules, config, false, online);
  const s = game.session.game;
  const me: Pair = (online ? online.mySeat : Math.max(0, seats.findIndex((x) => x.kind === 'human'))) === 1 ? 1 : 0;
  const opp: Pair = me === 0 ? 1 : 0;
  const over = game.session.status.kind !== 'playing';

  const [look, setLookState] = useState<ChessLook>(loadLook);
  const setLook = (next: ChessLook) => { setLookState(next); saveLook(next); };
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [selected, setSelected] = useState<Square | null>(null);
  const [asking, setAsking] = useState<{ from: Square; to: Square } | null>(null);
  const [banner, setBanner] = useState<{ seat: number; piece: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Carry the result into the next game on this device (a room server does this itself).
  useEffect(() => {
    if (!online && over) options.previous = carryOver(s);
  }, [online, over, s, options]);

  // New game: forget any half-made selection.
  useEffect(() => { setSelected(null); setAsking(null); }, [s.white, s.moves === 0]);

  // Smooth clock: the running seat counts down from its own balance.
  useEffect(() => {
    if (over) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [over]);

  // "Promotion": a full-screen flash on both players' screens for one second.
  const stamp = 'view' in game ? game.view.version : game.session.lastEvents;
  const shown = useRef(stamp);
  const lastPromotion = useRef<string | null>(null);
  useEffect(() => {
    if (shown.current === stamp) return;
    shown.current = stamp;
    if (s.moves === 0) lastPromotion.current = null; // a new game
    const event = game.session.lastEvents.find((e) => e.kind === 'promotion');
    if (!event) return;
    // A room update that repeats the same promotion (pause, resume) must not restart the banner.
    const promotionKey = `${s.moves}:${s.san ?? ''}:${event.seat ?? 0}:${String(event.piece ?? 'q')}`;
    if (lastPromotion.current === promotionKey) return;
    lastPromotion.current = promotionKey;
    setBanner({ seat: event.seat ?? 0, piece: String(event.piece ?? 'q') });
  }, [stamp, game.session.lastEvents]);

  // The banner's own timer: it lives and dies with the banner, so a clock tap
  // (which changes the stamp) can no longer cancel the dismissal.
  useEffect(() => {
    if (!banner) return;
    const id = setTimeout(() => setBanner(null), PROMOTION_MS);
    return () => clearTimeout(id);
  }, [banner]);

  // Pick my saved colour once, before the first move, if the rules allow it.
  const triedColour = useRef('');
  useEffect(() => {
    if (s.moves > 0 || !look.colour || s.colours[me] === look.colour) return;
    const key = `${s.white}:${look.colour}:${s.colours[opp]}`;
    if (triedColour.current === key || !colourAllowed(s, me, look.colour)) return;
    triedColour.current = key;
    game.humanMove(me, { kind: 'colour', id: look.colour } satisfies ChessMove);
  }, [s, me, opp, look.colour, game]);

  const chess = useMemo(() => new Chess(s.fen), [s.fen]);
  const mySide = sideOf(s, me);
  const myTurn = !over && s.side === me;
  const canMove = myTurn && s.phase === 'move';
  const mustTap = myTurn && s.phase === 'tap';
  const targets = selected && canMove ? chess.moves({ square: selected, verbose: true }) : [];
  const board = boardOf(look.board);
  const mine = pieceOf(s.colours[me]);
  const theirs = pieceOf(s.colours[opp]);
  const white = pieceOf(s.colours[s.white]);
  const black = pieceOf(s.colours[s.white === 0 ? 1 : 0]);
  const style = {
    '--sq-light': board.light, '--sq-dark': board.dark,
    '--pc-w': white.fill, '--pc-w-edge': white.edge, '--pc-b': black.fill, '--pc-b-edge': black.edge,
  } as CSSProperties;

  const remaining = (seat: Pair) => {
    if (over || s.side !== seat) return s.balances[seat] ?? 0;
    // The room's own deadline is the truth for the seat on the clock (it survives pauses).
    return game.remaining ?? timeLeftMs(s, seat, now);
  };
  const myTime = remaining(me);
  const theirTime = remaining(opp);
  const oppName = profiles[opp]?.name ?? 'Opponent';
  const myName = profiles[me]?.name ?? 'You';

  function tapSquare(square: Square) {
    if (!canMove || asking) return;
    const target = targets.find((m) => m.to === square);
    if (target) {
      if (target.promotion) { setAsking({ from: target.from, to: target.to }); return; }
      setSelected(null);
      game.humanMove(me, { kind: 'move', from: target.from, to: target.to });
      haptic(target.captured ? 'success' : 'tap');
      return;
    }
    const piece = chess.get(square);
    setSelected(piece && piece.color === mySide && selected !== square ? square : null);
  }

  function promoteTo(piece: Promotion) {
    if (!asking) return;
    game.humanMove(me, { kind: 'move', from: asking.from, to: asking.to, promotion: piece });
    setAsking(null);
    setSelected(null);
    haptic('success');
  }

  function tapClock() {
    if (!mustTap) return;
    game.humanMove(me, { kind: 'tap' });
    haptic('tap');
  }

  const toMove = over ? '' : s.side === me ? (s.phase === 'tap' ? 'Tap your clock' : 'Your move') : `${oppName}’s move`;
  const check = !over && chess.isCheck() && s.phase === 'move';
  // Black is shown from the other side, so each player always has their own pieces at the bottom.
  const flip = mySide === 'b';
  const rows = flip ? [...chess.board()].reverse().map((r) => [...r].reverse()) : chess.board();
  const squareAt = (rank: number, file: number) => {
    const f = flip ? 7 - file : file;
    const r = flip ? 7 - rank : rank;
    return `${'abcdefgh'[f]}${8 - r}` as Square;
  };

  const preStart = s.moves === 0 && !over;
  const tooSmall = myTime <= 30_000 && myTurn;

  return (
    <main className="chess-live" style={style}>
      <header className="cl-top">
        <button className="cl-back" aria-label="Leave the game" onClick={onExit}>‹</button>
        <button className="cl-gear" aria-label="Board options" aria-expanded={optionsOpen} onClick={() => setOptionsOpen(!optionsOpen)}>⚙</button>
        <div className="cl-opp" aria-label={`${oppName}’s clock`}>
          <span className="cl-opp-name" style={{ '--chip': theirs.fill } as CSSProperties}>{oppName}</span>
          <span className="cl-opp-clock">{clockText(theirTime)}</span>
        </div>
      </header>

      <div className={`cl-turn${s.side === me && !over ? ' mine' : ''}`} role="status">
        <strong>{toMove}</strong>
        {check && <span className="cl-check">Check</span>}
        {!over && s.mode === 'press' && s.bonus > 0 && s.side === me && s.phase === 'tap' && <span className="cl-bonus">+{s.bonus}s</span>}
      </div>

      <div className="cl-board" aria-label="Chess board">
        {rows.flatMap((row, rank) => row.map((piece, file) => {
          const square = squareAt(rank, file);
          const hint = look.legal && targets.some((m) => m.to === square);
          const last = s.last?.includes(square);
          return (
            <button key={square} type="button" disabled={over || !canMove || !!asking}
              className={`cl-square ${(rank + file) % 2 ? 'dark' : 'light'}${last ? ' last' : ''}${hint ? ' legal' : ''}${selected === square ? ' picked' : ''}`}
              aria-label={`${square}${piece ? `, ${piece.color === mySide ? 'your' : 'their'} ${NAMES[piece.type]}` : ''}`}
              onClick={() => tapSquare(square)}>
              {piece && <span aria-hidden className={`cl-piece side-${piece.color}`}>{GLYPHS[piece.type]}</span>}
            </button>
          );
        }))}
        {asking && (
          <div className="cl-promote" role="dialog" aria-label="Choose your new piece">
            {PROMOTIONS.map((p) => (
              <button key={p} type="button" aria-label={NAMES[p as PieceSymbol]} onClick={() => promoteTo(p)}>
                <span className={`cl-piece side-${mySide}`}>{GLYPHS[p as PieceSymbol]}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {(preStart || optionsOpen) && (
        <section className="cl-options" aria-label="Board options">
          {preStart && (
            <div className="cl-row">
              <span>Your pieces</span>
              <div className="cl-swatches">
                {PIECE_COLOURS.map((c) => (
                  <button key={c.id} type="button" className="cl-swatch" title={c.name} aria-label={c.name}
                    aria-pressed={s.colours[me] === c.id} disabled={s.colours[me] !== c.id && !colourAllowed(s, me, c.id)}
                    style={{ background: c.fill, borderColor: c.edge === '#f5f1e8' ? c.fill : c.edge } as CSSProperties}
                    onClick={() => { setLook({ ...look, colour: c.id }); game.humanMove(me, { kind: 'colour', id: c.id }); }} />
                ))}
              </div>
              <small>{s.white === me ? 'You move first, so your pieces are the lighter ones.' : `${oppName} moves first with the lighter pieces.`}</small>
            </div>
          )}
          <div className="cl-row">
            <span>Board</span>
            <div className="cl-swatches">
              {BOARDS.map((b) => (
                <button key={b.id} type="button" className="cl-board-swatch" title={b.name} aria-label={b.name} aria-pressed={look.board === b.id}
                  style={{ background: `conic-gradient(${b.dark} 0 25%, ${b.light} 0 50%, ${b.dark} 0 75%, ${b.light} 0)` }}
                  onClick={() => setLook({ ...look, board: b.id })} />
              ))}
            </div>
          </div>
          <label className="cl-toggle">
            <input type="checkbox" checked={look.legal} onChange={(e) => setLook({ ...look, legal: e.target.checked })} />
            Show legal moves
          </label>
        </section>
      )}

      <footer className="cl-bottom">
        <button type="button" className={`cl-clock${mustTap ? ' tap' : ''}${myTurn ? ' running' : ''}${tooSmall ? ' low' : ''}`}
          disabled={!mustTap} aria-label={mustTap ? 'Tap your clock to pass the turn' : 'Your clock'} onClick={tapClock}>
          <span className="cl-clock-name" style={{ '--chip': mine.fill } as CSSProperties}>{myName}</span>
          <strong>{clockText(myTime)}</strong>
          <span className="cl-clock-hint">{mustTap ? 'TAP' : myTurn ? 'Your move' : ' '}</span>
        </button>
      </footer>

      {banner && (
        <div className="cl-promotion" role="status" aria-live="assertive">
          <span className="cl-promotion-crown" aria-hidden>♛</span>
          <strong>Promotion</strong>
          <span>{profiles[banner.seat]?.name ?? ''} · {NAMES[banner.piece as PieceSymbol] ?? 'queen'}</span>
        </div>
      )}

      {isChessState(s) && over && (
        <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
          <p className="cl-reason">{s.result.kind === 'won' ? `${profiles[s.result.winners[0]!]?.name ?? 'Winner'} ${s.reason}.` : s.reason}</p>
          {s.result.kind === 'won' && <p className="note">{profiles[s.result.winners[0]!]?.name} moves first next game.</p>}
        </ResultPanel>
      )}
    </main>
  );
}

import { BoardStamp } from '../../ui/BoardStamp';
import { Confetti } from '../../ui/Confetti';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { haptic } from '../../ui/feedback';
import { useEffect, useRef, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { cryptoRng } from '../../engine/rng';
import type { AiLevel } from '../../engine/types';
import { OpponentPicker } from '../../ui/ComputerOptions';
import { chooseChessMove } from './computer';
import { play } from '../../ui/sound';
import { opponent, rewardMove, startChessClock, switchChessClock, timeLeft, type ChessClock, type ChessMode, type Side } from './clock';
import { BOARDS, PIECE_COLOURS, boardOf, loadLook, pieceOf, saveLook, type ChessLook } from './looks';
import type { CSSProperties } from 'react';
import { canStillMate } from './timeout';
import { gameNow, isGameClockPaused } from '../../ui/gameClock';
import '../experienced.css';

const MODES = [
  { id: 'classic', title: 'Classic', note: 'Take your time. The board decides.' },
  { id: 'race', title: 'Chess Race', note: 'Each side gets 10 or 15 minutes. Move, then tap your clock.' },
  { id: 'press', title: 'Chess Press', note: 'Start with 5 minutes. Each move adds 30 seconds. A capture adds another minute.' },
] as const;
const SIDES: Side[] = ['w', 'b'];
let NAMES: Record<Side, string> = { w: 'White', b: 'Black' };
const PIECES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
// \uFE0E asks for the plain text glyph, so phones never swap in a colour emoji that ignores the piece colour.
const GLYPHS = { p: '♟\uFE0E', n: '♞\uFE0E', b: '♝\uFE0E', r: '♜\uFE0E', q: '♛\uFE0E', k: '♚\uFE0E' };
const PROMOTIONS: PieceSymbol[] = ['q', 'r', 'b', 'n'];

function minutesSeconds(milliseconds: number) {
  const remaining = Math.ceil(milliseconds / 1000);
  return `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
}

function outcome(game: Chess) {
  if (game.isCheckmate()) return `${NAMES[opponent(game.turn())]} wins by checkmate.`;
  if (game.isStalemate()) return 'Draw by stalemate.';
  if (game.isInsufficientMaterial()) return 'Draw by insufficient material.';
  if (game.isThreefoldRepetition()) return 'Draw by repetition.';
  if (game.isDrawByFiftyMoves()) return 'Draw by the fifty-move rule.';
  return '';
}

export function ChessScreen({ onExit }: { onExit: () => void }) {
  const [mode, setMode] = useState<ChessMode>('classic');
  const [minutes, setMinutes] = useState<10 | 15>(10);
  const [level, setLevel] = useState<AiLevel | null>(null);
  const [started, setStarted] = useState(false);
  const [game, setGame] = useState(() => new Chess());
  const [clock, setClock] = useState<ChessClock | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState(false);
  const [time, setTime] = useState(0);
  const [result, setResult] = useState('');
  const [selected, setSelected] = useState<Square | null>(null);
  const [last, setLast] = useState<Square[]>([]);
  const [promotion, setPromotion] = useState<Square | null>(null);
  const [award, setAward] = useState('');
  const [notation, setNotation] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const lowWarned = useRef<Record<string, boolean>>({});
  const [look, setLookState] = useState<ChessLook>(loadLook);
  const setLook = (next: ChessLook) => { setLookState(next); saveLook(next); };
  NAMES = { w: pieceOf(look.w).name, b: pieceOf(look.b).name };
  const boardStyle = {
    '--sq-light': boardOf(look.board).light, '--sq-dark': boardOf(look.board).dark,
    '--pc-w': pieceOf(look.w).fill, '--pc-w-edge': pieceOf(look.w).edge,
    '--pc-b': pieceOf(look.b).fill, '--pc-b-edge': pieceOf(look.b).edge,
  } as CSSProperties;
  const timed = mode !== 'classic';
  const computerTurn = level !== null && game.turn() === 'b';
  const modeTitle = MODES.find((entry) => entry.id === mode)!.title;

  useEffect(() => {
    if (!clock || result) return;
    const update = () => {
      const now = gameNow();
      setTime(now);
      const rem = timeLeft(clock, clock.side, now);
      if (rem === 0) {
        play('timeout', 'chess');
        haptic('error');
        setResult(timeoutResult(clock.side));
        return;
      }
      for (const mark of [30_000, 10_000]) {
        const key = `${clock.side}:${mark}`;
        if (rem <= mark && !lowWarned.current[key]) {
          lowWarned.current[key] = true;
          play('wrong', 'chess');
          haptic('tap');
        } else if (rem > mark && lowWarned.current[key]) {
          lowWarned.current[key] = false;
        }
      }
    };
    const timer = window.setInterval(update, 150);
    return () => window.clearInterval(timer);
  }, [clock, result]);

  useEffect(() => {
    if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
  }, [started]);

  function start() {
    const now = gameNow();
    lowWarned.current = {};
    setGame(new Chess());
    setClock(timed ? startChessClock(mode === 'press' ? 5 : minutes, now) : null);
    setTime(now);
    setResult('');
    setPendingSwitch(false);
    setSelected(null);
    setLast([]);
    setPromotion(null);
    setAward('');
    setNotation('');
    setStarted(true);
  }

  function timeoutResult(flagged: Side): string {
    const other = opponent(flagged);
    return canStillMate(game, other) ? `${NAMES[other]} wins on time.` : `Draw: ${NAMES[flagged]} ran out of time, but ${NAMES[other]} cannot checkmate.`;
  }

  function flagAt(now: number) {
    if (!clock || timeLeft(clock, clock.side, now) > 0) return false;
    setTime(now);
    play('timeout', 'chess');
    haptic('error');
    setResult(timeoutResult(clock.side));
    return true;
  }

  const targets = selected && !pendingSwitch && !result ? game.moves({ square: selected, verbose: true }) : [];

  function move(to: Square, promote?: PieceSymbol) {
    if (!selected || result || pendingSwitch) return;
    const now = gameNow();
    if (flagAt(now)) return;
    const legal = targets.filter((item) => item.to === to);
    if (!legal.length) return;
    if (legal.some((item) => item.promotion) && !promote) {
      setPromotion(to);
      return;
    }
    commitMove(selected, to, promote, now);
  }

  function commitMove(from: Square, to: Square, promote: PieceSymbol | undefined, now: number) {
    const played = game.move({ from, to, promotion: promote });
    setLast([played.from, played.to]);
    setNotation(played.san);
    setSelected(null);
    setPromotion(null);
    setTime(now);
    const end = outcome(game);
    if (clock) {
      const rewarded = rewardMove(clock, mode, Boolean(played.captured), now);
      setClock(level !== null && !end ? switchChessClock(rewarded, now) : rewarded);
      setAward(mode === 'press' ? (played.captured ? '+1:30 for capturing' : '+0:30 for moving') : '');
    }
    play(end && game.isCheckmate() ? 'win' : game.isCheck() ? 'good' : played.captured ? 'capture' : 'move', 'chess');
    haptic(end && game.isCheckmate() ? 'win' : played.captured ? 'success' : 'tap');
    if (end) setResult(end);
    else if (clock && level === null) setPendingSwitch(true);
  }

  function tap(square: Square) {
    if (result || pendingSwitch || promotion || computerTurn || flagAt(gameNow())) return;
    if (targets.some((item) => item.to === square)) move(square);
    else setSelected(selected !== square && game.get(square)?.color === game.turn() ? square : null);
  }

  function handoff() {
    if (!clock || !pendingSwitch || result) return;
    const now = gameNow();
    if (flagAt(now)) return;
    setTime(now);
    setClock(switchChessClock(clock, now));
    setPendingSwitch(false);
    setAward('');
    play('close', 'chess');
    haptic('tap');
  }

  useEffect(() => {
    if (!started || !level || !computerTurn || result) return;
    const timer = window.setTimeout(() => {
      if (isGameClockPaused() || flagAt(gameNow())) return;
      const answer = chooseChessMove(game, level, cryptoRng());
      const now = gameNow();
      if (answer && !flagAt(now)) commitMove(answer.from, answer.to, answer.promotion, now);
    }, 340);
    return () => window.clearTimeout(timer);
  }, [started, level, computerTurn, result, game, clock]);

  if (!started) {
    return (
      <main className="setup strategy-page">
        <div className="play-bar"><button className="re-back" aria-label="Back to games" onClick={onExit}>‹ Games</button><h1>Chess</h1></div>
        <section className="strategy-panel strategy-intro">
          <h2>Choose how to play</h2>
          <p>Checkmate to win.</p>
          <OpponentPicker level={level} onChange={setLevel} />
          <div className="strategy-modes" aria-label="Chess mode">
            {MODES.map((entry) => (
              <button key={entry.id} type="button" className="strategy-choice" aria-pressed={mode === entry.id} onClick={() => setMode(entry.id)}>
                <strong>{entry.title}</strong><span>{entry.note}</span>
              </button>
            ))}
          </div>
          {mode === 'race' && <fieldset className="strategy-options">
            <legend>Clock per player</legend>
            {[10, 15].map((n) => (
              <button key={n} className="chip" type="button" aria-pressed={minutes === n} onClick={() => setMinutes(n as 10 | 15)}>{n} minutes</button>
            ))}
          </fieldset>}
          <fieldset className="strategy-options chess-look">
            <legend>Board</legend>
            <div className="chess-swatches">
              {BOARDS.map((b) => (
                <button key={b.id} type="button" className="chess-board-swatch" aria-pressed={look.board === b.id} aria-label={b.name} title={b.name}
                  style={{ background: `conic-gradient(${b.dark} 0 25%, ${b.light} 0 50%, ${b.dark} 0 75%, ${b.light} 0)` }}
                  onClick={() => setLook({ ...look, board: b.id })} />
              ))}
            </div>
            {(['w', 'b'] as const).map((side) => (
              <div key={side} className="chess-piece-row">
                <span>{side === 'w' ? 'Moves first' : level ? 'Computer' : 'Moves second'}</span>
                <div className="chess-swatches">
                  {PIECE_COLOURS.map((c) => (
                    <button key={c.id} type="button" className="chess-piece-swatch" aria-label={`${side === 'w' ? 'First' : 'Second'} player: ${c.name}`} title={c.name}
                      aria-pressed={look[side] === c.id} disabled={look[side === 'w' ? 'b' : 'w'] === c.id}
                      style={{ color: c.fill, WebkitTextStroke: `1px ${c.edge}` } as CSSProperties}
                      onClick={() => setLook({ ...look, [side]: c.id })}>{'♚\uFE0E'}</button>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
          <button className="primary strategy-start" onClick={start}>Start {mode === 'classic' ? 'Classic' : modeTitle}</button>
        </section>
      </main>
    );
  }

  const turnSide = pendingSwitch && clock ? clock.side : game.turn();
  return (
    <main className="play strategy-page chess-page">
      <Confetti active={result.includes('wins')} />
      <div className="play-bar">
        <button className="re-back" aria-label="Back to Chess setup" onClick={() => { if (result) setStarted(false); else setConfirmLeave(true); }}>‹ Setup</button>
        <h1>{mode === 'classic' ? 'Classic Chess' : modeTitle}</h1>
      </div>
      {confirmLeave && (
        <ConfirmSheet
          title="Leave this match?"
          message="Your current Chess game will end."
          confirmLabel="Leave match"
          cancelLabel="Stay"
          onConfirm={() => { setConfirmLeave(false); setStarted(false); }}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
      {clock && <div className="strategy-clocks">
        {SIDES.map((side) => {
          const active = !result && clock.side === side;
          const pressable = active && pendingSwitch;
          const remaining = timeLeft(clock, side, time);
          const low = active && remaining <= 30_000;
          return (
            <button className={`strategy-clock${active ? ' active' : ''}${pressable ? ' handoff' : ''}${low ? ' low' : ''}`} key={side} disabled={!pressable}
              aria-label={pressable ? `Switch clock after ${NAMES[side]} moves` : undefined} onClick={handoff}>
              <span className="strategy-clock-side">{side === 'b' && level ? `${NAMES.b} · Computer` : NAMES[side]}<span aria-hidden>{pressable ? '↪' : active ? '●' : ''}</span></span>
              <strong>{minutesSeconds(remaining)}</strong>
              <span className="strategy-clock-state">{pressable ? 'Tap to switch' : low ? 'Time running low' : active ? 'On the clock' : 'Waiting'}</span>
            </button>
          );
        })}
      </div>}
      <div className={`strategy-turn${result ? ' strategy-outcome' : ''}`} role="status">
        <strong>{result || (pendingSwitch ? `Tap to pass to ${NAMES[opponent(turnSide)]}` : `${computerTurn ? 'Computer' : NAMES[turnSide]} to move`)}</strong>
        {!result && (award
          ? <span className="strategy-award">{award}</span>
          : game.isCheck() && !pendingSwitch && <span className="strategy-check">Check</span>)}
      </div>
      <div className="strategy-chess-board" aria-label="Chess board" style={boardStyle}>
        <BoardStamp size="24%" />
        {game.board().flatMap((row, rank) => row.map((piece, file) => {
          const square = `${'abcdefgh'[file]}${8 - rank}` as Square;
          const target = targets.some((item) => item.to === square);
          return (
            <button key={square} disabled={Boolean(result) || pendingSwitch || promotion !== null || computerTurn} type="button"
              className={`strategy-square ${(rank + file) % 2 ? 'dark' : 'light'} ${last.includes(square) ? 'last' : ''} ${target ? 'legal' : ''}`}
              aria-label={`${square}${piece ? `, ${NAMES[piece.color]} ${PIECES[piece.type]}` : ''}${target ? ', legal move' : ''}`}
              aria-pressed={selected === square} onClick={() => tap(square)}>
              {file === 0 && <span aria-hidden className="strategy-coordinate rank">{8 - rank}</span>}
              {rank === 7 && <span aria-hidden className="strategy-coordinate file">{square[0]}</span>}
              {piece && <span aria-hidden className={`strategy-chess-piece side-${piece.color}`}>{GLYPHS[piece.type]}</span>}
            </button>
          );
        }))}
      </div>
      {promotion && !result && <section className="strategy-panel" aria-label="Promote pawn">
        <h2>Promote your pawn</h2>
        <div className="actions">
          {PROMOTIONS.map((type) => <button key={type} className="chip" onClick={() => move(promotion, type)}>{PIECES[type]}</button>)}
          <button className="chip" onClick={() => setPromotion(null)}>Cancel</button>
        </div>
      </section>}
      {notation && <p className="strategy-last-move">Last move <strong>{notation}</strong></p>}
      {result && <button className="primary strategy-start" onClick={start}>Play again</button>}
    </main>
  );
}

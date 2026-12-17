import { useEffect, useId, useMemo, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import {
  CHECKERS_BOARD_LOOKS,
  CHECKERS_PIECE_COLOURS,
  CheckersBoard,
  checkersPieceHex,
  defaultPieceColours,
  type CheckersBoardLook,
  type CheckersPieceColour,
} from './Board';
import { availableHuffs, checkersRules, legalMoves, MINES, plantSquares, toPlant, type CheckersMove, type Variant } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'move':
      return 'move';
    case 'huff':
      return 'surprise';
    case 'capture':
    case 'crown':
    case 'shield':
    case 'mine-blocked':
      return 'capture';
    case 'mine':
      return 'explosion';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

/** The banner line for a turn's events, or null. */
export function eventMessage(events: GameEvent[], name: (seat: Seat) => string): string | null {
  const find = (kind: string) => events.find((e) => e.kind === kind);
  const huff = find('huff');
  if (huff) return `${name(huff.seat as Seat)} huffed a piece.`;
  const mine = find('mine');
  if (mine) return `Boom! ${name(mine.seat as Seat)}'s piece hit a mine.`;
  const blocked = find('mine-blocked');
  if (blocked) return `${name(blocked.seat as Seat)}'s shield defused a mine!`;
  const shield = find('shield');
  if (shield) return `${name(shield.seat as Seat)} shielded a piece until their next turn.`;
  if (find('start')) return `Mines are planted. ${name(0)} moves first.`;
  const timeout = find('timeout');
  if (timeout) return find('planted') ? `Time's up — ${name(timeout.seat as Seat)}'s mines went in at random.` : `Time's up — ${name(timeout.seat as Seat)} loses the turn.`;
  return null;
}

export function CheckersScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  variant,
  onExit,
  online,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  variant: Variant;
  onExit: () => void;
  /** Remote room: the server referees and this device is one seat. */
  online?: OnlineHandle;
}) {
  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  // One screen with two people: planting is secret, so pass the device behind a curtain.
  const [curtain, setCurtain] = useState<Seat | null>(null);
  const [picks, setPicks] = useState<number[]>([]);
  const [armed, setArmed] = useState(false);
  const [huffing, setHuffing] = useState(false);
  const [huffError, setHuffError] = useState(false);
  const stylesId = useId();
  const [boardLook, setBoardLook] = useState<CheckersBoardLook>('rose');
  const [pieceColours, setPieceColours] = useState<[CheckersPieceColour, CheckersPieceColour]>(() => defaultPieceColours(profiles));
  const seatColours = pieceColours.map(checkersPieceHex);

  const config = useMemo(() => ({ seats, options: { variant }, timerOn, turnSeconds, soundFor }), [seats, variant, timerOn, turnSeconds]);
  const game = useGame(checkersRules, config, !online && curtain !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const name = (seat: Seat) => profiles[seat]?.name ?? `Player ${seat + 1}`;
  const bottomSeat = online ? online.mySeat : seats[0]?.kind === 'computer' && seats[1]?.kind === 'human' ? 1 : 0;

  // Who is acting on this device right now.
  const actor: Seat | null = online
    ? checkersRules.canMove!(s, online.mySeat)
      ? online.mySeat
      : null
    : game.isHumanTurn
      ? game.seat
      : null;
  const planting = s.phase === 'plant' && actor !== null && curtain === null;

  // Put the curtain up whenever a person on a shared screen is due to plant.
  const sharedScreen = !online && humans.length > 1;
  const planter = s.phase === 'plant' && !online && game.isHumanTurn ? game.seat : null;
  useEffect(() => {
    setPicks([]);
    if (sharedScreen && planter !== null) setCurtain(planter);
  }, [sharedScreen, planter]);
  useEffect(() => setArmed(false), [s.lastMove, s.turn]);

  const [banner, setBanner] = useState<{ text: string; key: number } | null>(null);
  useEffect(() => {
    const text = eventMessage(game.session.lastEvents, name);
    if (!text) return;
    setBanner({ text, key: Date.now() });
    const id = setTimeout(() => setBanner(null), 2800);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- names change only between games
  }, [game.session.lastEvents]);

  // Mines this device may show: your own (online, or the one person playing a computer), all at the end.
  const viewer: Seat | null = online ? online.mySeat : humans.length === 1 ? humans[0]! : null;
  const mines = over ? s.planted.flat().filter((x) => x >= 0) : viewer !== null ? (s.mines[viewer] ?? []) : [];

  const counts = [0, 1].map((seat) => s.board.filter((p) => p?.seat === seat).length);
  const seatMarker = (seat: number) => (seat === 0 ? '◆' : '○');
  const badges: Record<number, string> = {
    0: `${seatMarker(0)} ${counts[0]} pieces${variant === 'modern' && s.shieldUsed[0] ? '' : variant === 'modern' ? ' · 🛡' : ''}`,
    1: `${seatMarker(1)} ${counts[1]} pieces${variant === 'modern' && s.shieldUsed[1] ? '' : variant === 'modern' ? ' · 🛡' : ''}`,
  };
  const moves = actor !== null && s.phase === 'play' ? legalMoves(s, actor) : [];
  const kitchen = variant === 'kitchen';
  const huffs = actor !== null ? availableHuffs(s, actor) : [];
  const mayHuff = huffs.length > 0;
  useEffect(() => {
    if (mayHuff) return;
    setHuffing(false);
    setHuffError(false);
  }, [mayHuff]);
  const mustCapture = !kitchen && moves.length > 0 && moves[0]!.captures.length > 0;
  const canShield = variant === 'modern' && actor !== null && s.phase === 'play' && !s.shieldUsed[actor];

  const move = (m: CheckersMove) => {
    if (actor === null) return;
    game.humanMove(actor, armed ? { ...m, shield: true } : m);
  };
  const tapHuff = (square: number) => {
    const match = huffs.find((action) => action.square === square);
    if (actor === null || !match) {
      setHuffError(true);
      return;
    }
    setHuffError(false);
    setHuffing(false);
    void game.humanMove(actor, match);
  };
  const tapPlant = (sq: number) => setPicks((p) => (p.includes(sq) ? p.filter((x) => x !== sq) : p.length < MINES ? [...p, sq] : [p[1]!, sq]));
  const confirmPlant = () => {
    if (actor === null || picks.length !== MINES) return;
    game.humanMove(actor, { kind: 'plant', squares: picks });
    setPicks([]);
  };

  const setSeatColour = (seat: 0 | 1, colour: CheckersPieceColour) => {
    setPieceColours((prev) => {
      const other = seat === 0 ? 1 : 0;
      if (prev[other] === colour) return [prev[1], prev[0]];
      return seat === 0 ? [colour, prev[1]] : [prev[0], colour];
    });
  };

  const waitingFor = toPlant(s).filter((seat) => seat !== actor);
  const line = over
    ? 'Game over'
    : s.phase === 'plant'
      ? planting
        ? `${name(actor!)}, tap ${MINES} squares in your half to hide your mines. Only enemy pieces set them off.`
        : curtain !== null
          ? 'Planting mines in secret…'
          : `Waiting for ${waitingFor.map(name).join(' and ')} to plant…`
      : actor !== null
        ? `${name(actor)}, ${mayHuff && huffing ? 'tap the opponent’s piece you want to huff' : mustCapture ? 'forced jump — tap a highlighted piece' : 'tap a piece, then where it goes'}`
        : `${name(s.turn)} is ${seats[s.turn]?.kind === 'computer' ? 'thinking' : 'moving'}…`;

  return (
    <main className="play theme-checkers ck-page" data-checkers-guide={kitchen ? 'off' : undefined}>
      <div className="play-bar">
        <button className="re-back" onClick={onExit}>
          ‹ Games
        </button>
        <h1>{kitchen ? 'Flying Kings' : `Flying Kings · ${variant === 'modern' ? 'Modern' : 'Classic'}`}</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={s.phase === 'plant' ? null : game.seat} badges={badges} seatColours={seatColours} />
      <TurnTimer boardPulse remaining={curtain !== null ? null : game.remaining} total={turnSeconds * 1000} />
      <div className="ck-statusrow">
        <p className={`turn-line ${mustCapture ? 'ck-must-line' : ''}`} aria-live="polite">
          {mustCapture && <span className="ck-jump-badge">Jump required</span>}
          {line}
        </p>
      </div>
      <ResultPanel status={game.session.status} profiles={profiles} seatColours={seatColours} onAgain={game.restart} onExit={onExit}>
        {variant === 'modern' && <p className="result-sub">Every mine is now shown on the board (✹).</p>}
      </ResultPanel>

      {curtain !== null && (
        <section className="sk-card im-curtain">
          <h2>Pass the device to {name(curtain)}</h2>
          <p>Everyone else, look away while the mines go in.</p>
          <button className="primary" onClick={() => setCurtain(null)}>
            I'm {name(curtain)} — plant my mines
          </button>
        </section>
      )}

      {mayHuff && (
        <div className="ck-tools">
          <button className={`chip ${huffing ? 'on' : ''}`} aria-pressed={huffing} onClick={() => {
            setHuffError(false);
            setHuffing((active) => !active);
          }}>{huffing ? 'Cancel huff' : 'Huff a piece'}</button>
          {huffError && <p className="note" role="status">Choose a piece that missed its jump.</p>}
        </div>
      )}
      <div className="board-wrap ck-board-wrap">
        <CheckersBoard
          state={s}
          profiles={profiles}
          moves={moves}
          onMove={move}
          mines={planting ? [] : mines}
          plant={planting ? { allowed: plantSquares(actor!), picked: picks, onTap: tapPlant } : undefined}
          bottomSeat={planting ? (actor === 1 ? 1 : 0) : bottomSeat}
          boardLook={boardLook}
          pieceColours={pieceColours}
          mustCapture={mustCapture}
          guide={!kitchen}
          huff={mayHuff && huffing ? { onTap: tapHuff } : undefined}
        />
        {banner && (
          <div key={banner.key} className="banner" role="alert">
            {banner.text}
          </div>
        )}
      </div>

      {planting && (
        <div className="ck-tools">
          <button className="primary" disabled={picks.length !== MINES} onClick={confirmPlant}>
            {picks.length === MINES ? 'Hide my mines' : `Pick ${MINES - picks.length} more`}
          </button>
        </div>
      )}
      {canShield && (
        <div className="ck-tools">
          <button className={`chip ${armed ? 'on' : ''}`} aria-pressed={armed} onClick={() => setArmed((a) => !a)}>
            🛡 {armed ? 'Shield on — your next move is protected' : 'Use my shield on this move'}
          </button>
        </div>
      )}

      <details className="ck-customize">
        <summary>
          <span>Board &amp; pieces</span>
          <span className="ck-customize-summary">
            {CHECKERS_BOARD_LOOKS.find((b) => b.id === boardLook)?.label} · {pieceColours[0]} vs {pieceColours[1]}
          </span>
        </summary>
        <div className="ck-customize-body">
          {online && <p className="note ck-customize-note">Board and piece colours apply to this device.</p>}
          <fieldset className="ck-picker-group">
            <legend>Board look</legend>
            <div className="ck-look-row" role="radiogroup" aria-label="Board look">
              {CHECKERS_BOARD_LOOKS.map((look) => (
                <label key={look.id} className={`ck-look-btn ${boardLook === look.id ? 'on' : ''}`}>
                  <input
                    type="radio"
                    name={`${stylesId}-board`}
                    checked={boardLook === look.id}
                    onChange={() => setBoardLook(look.id)}
                  />
                  <span className="ck-look-swatch" aria-hidden>
                    <i style={{ background: look.light }} />
                    <i style={{ background: look.dark }} />
                  </span>
                  <span>{look.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="ck-pieces-grid" aria-describedby={`${stylesId}-swap`}>
            {([0, 1] as const).map((seat) => (
              <fieldset key={seat} className="ck-picker-group">
                <legend>
                  {seatMarker(seat)} {name(seat)} pieces
                </legend>
                <div className="ck-colour-row" role="radiogroup" aria-label={`${name(seat)} piece colour`}>
                  {CHECKERS_PIECE_COLOURS.map((c) => {
                    const active = pieceColours[seat] === c.id;
                    return (
                      <label key={c.id} className={`ck-colour-btn ${active ? 'on' : ''}`}>
                        <input
                          type="radio"
                          name={`${stylesId}-seat-${seat}`}
                          aria-label={`${name(seat)} ${c.label}`}
                          checked={active}
                          onChange={() => setSeatColour(seat, c.id)}
                        />
                        <span className="ck-colour-dot" style={{ background: c.hex }} aria-hidden />
                        <span>{c.label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>
          <p className="note ck-customize-note" id={`${stylesId}-swap`}>Pick the other player’s colour to swap colours.</p>
        </div>
      </details>
    </main>
  );
}

import { useEffect, useMemo, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { MorrisBoard } from './Board';
import { coachTip, legalMoves, morrisRules, onBoard, phaseOf } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'place':
    case 'move':
      return 'move';
    case 'remove':
      return 'capture';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

const PHASE_LABEL = { placing: 'Placing', moving: 'Moving', flying: 'Flying' } as const;

export function MorrisScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  coach = false,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  /** Remote room: the server referees and this device is one seat. */
  online?: OnlineHandle;
  /** Practice mode: plain-language tips and highlighted points every turn. */
  coach?: boolean;
}) {
  const config = useMemo(() => ({ seats, options: {}, timerOn, turnSeconds, soundFor }), [seats, timerOn, turnSeconds]);
  const game = useGame(morrisRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const moves = game.isHumanTurn ? legalMoves(s) : [];
  const tip = coach && game.isHumanTurn ? coachTip(s, game.seat!) : null;

  const [banner, setBanner] = useState<{ text: string; key: number } | null>(null);
  useEffect(() => {
    const ev = game.session.lastEvents;
    const mill = ev.find((e) => e.kind === 'mill');
    const timeout = ev.find((e) => e.kind === 'timeout');
    const text = mill
      ? `Mill! ${profiles[mill.seat as number]!.name} takes a piece.`
      : timeout
        ? `Time's up — ${profiles[timeout.seat as number]!.name} loses the turn.`
        : null;
    if (!text) return;
    setBanner({ text, key: Date.now() });
    const id = setTimeout(() => setBanner(null), 2200);
    return () => clearTimeout(id);
  }, [game.session.lastEvents, profiles]);

  const badges: Record<number, string> = {};
  [0, 1].forEach((seat) => (badges[seat] = `${PHASE_LABEL[phaseOf(s, seat)]} · ${onBoard(s, seat) + s.inHand[seat]!} left`));

  return (
    <main className="play theme-morris">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← {coach ? 'Back' : 'Games'}
        </button>
        <h1>{coach ? 'Practice game' : "Nine Men's Morris"}</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={game.seat} badges={badges} />
      <TurnTimer boardPulse remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over
          ? 'Game over'
          : game.isHumanTurn
            ? `${profiles[game.seat!]!.name}, ${
                phaseOf(s, game.seat!) === 'placing' ? 'place a piece on any empty point' : phaseOf(s, game.seat!) === 'flying' ? 'fly a piece to any empty point' : 'slide a piece along a line'
              }`
            : `${profiles[game.seat!]!.name} is thinking…`}
      </p>
      {tip && tip.text && (
        <section className="coach small" aria-live="polite">
          <h2>Coach</h2>
          <p>{tip.text}</p>
        </section>
      )}
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        {coach && game.session.status.kind === 'won' && (
          <p className="result-sub">You have played a full game. You know Nine Men's Morris.</p>
        )}
      </ResultPanel>
      <div className="board-wrap">
        <MorrisBoard state={s} profiles={profiles} moves={moves} onMove={(m) => game.humanMove(game.seat!, m)} hint={tip?.points} />
        {banner && (
          <div key={banner.key} className="banner" role="alert">
            {banner.text}
          </div>
        )}
      </div>
    </main>
  );
}

import { useEffect, useMemo, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { COLOUR_HEX, COLOUR_NAME, Placer } from './Placer';
import { coachTip, corneredRules, seatScores, squaresLeft, type CorneredState } from './rules';

function soundFor(e: GameEvent): SoundName | null {
  if (e.kind === 'move') return 'move';
  if (e.kind === 'out') return 'timeout';
  if (e.kind === 'win') return 'win';
  return null;
}

function coloursOf(s: CorneredState, seat: number): number[] {
  return s.seatOf.flatMap((st, c) => (st === seat ? [c] : []));
}

export function CorneredScreen({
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
  coach?: boolean;
}) {
  const config = useMemo(() => ({ seats, options: { players: seats.length }, timerOn, turnSeconds, soundFor }), [seats, timerOn, turnSeconds]);
  const game = useGame(corneredRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const tip = coach && game.isHumanTurn ? coachTip(s) : null;

  const [banner, setBanner] = useState<{ text: string; key: number } | null>(null);
  useEffect(() => {
    const out = game.session.lastEvents.filter((e) => e.kind === 'out');
    const timeout = game.session.lastEvents.find((e) => e.kind === 'timeout');
    const text = out.length
      ? `${out.map((e) => COLOUR_NAME[e.colour as number]).join(' and ')} can't fit any more pieces — out.`
      : timeout
        ? `Time's up — ${profiles[timeout.seat as number]!.name} loses the turn.`
        : null;
    if (!text || over) return;
    setBanner({ text, key: Date.now() });
    const id = setTimeout(() => setBanner(null), 2600);
    return () => clearTimeout(id);
  }, [game.session.lastEvents, profiles, over]);

  const badges = Object.fromEntries(
    profiles.map((_, seat) => [
      seat,
      coloursOf(s, seat)
        .map((c) => `${COLOUR_NAME[c]} ${squaresLeft(s, c)}${s.out[c] ? ' (out)' : ''}`)
        .join(' · '),
    ]),
  );
  const scores = seatScores(s);

  return (
    <main className="play theme-cornered">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← {coach ? 'Back' : 'Games'}
        </button>
        <h1>{coach ? 'Practice game' : 'Cornered'}</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={game.seat} badges={badges} />
      <TurnTimer boardPulse remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over ? (
          'Game over'
        ) : (
          <>
            <span className="cn-dot" style={{ background: COLOUR_HEX[s.turn] }} />
            {game.isHumanTurn ? `${profiles[game.seat!]!.name}: place a ${COLOUR_NAME[s.turn]!.toLowerCase()} piece` : `${profiles[game.seat!]!.name} is thinking…`}
          </>
        )}
      </p>
      {tip && (
        <section className="coach small" aria-live="polite">
          <h2>Coach</h2>
          <p>{tip.text}</p>
        </section>
      )}
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">Squares left (lowest wins): {profiles.map((p, i) => `${p.name} ${scores[i]}`).join(' · ')}</p>
      </ResultPanel>
      <div className="board-wrap">
        <Placer
          state={s}
          colour={s.turn}
          active={game.isHumanTurn && !over}
          onPlace={(m) => game.humanMove(game.seat!, m)}
          hint={tip?.cells}
        />
        {banner && !over && (
          <div key={banner.key} className="banner" role="alert">
            {banner.text}
          </div>
        )}
      </div>
    </main>
  );
}

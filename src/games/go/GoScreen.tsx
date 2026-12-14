import { useEffect, useMemo, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { GoBoard } from './Board';
import { coachTip, goRules, legalPlacements, type BoardSize, type GoState } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'place':
      return 'move';
    case 'capture':
      return 'capture';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

export const STONE = ['Black', 'White'] as const;

export function ScoreTable({ s, names }: { s: GoState; names: string[] }) {
  if (!s.score) return null;
  const sc = s.score;
  return (
    <table className="go-score">
      <thead>
        <tr>
          <th />
          <th>{names[0]} (Black)</th>
          <th>{names[1]} (White)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Stones on board</td>
          <td>{sc.stones[0]}</td>
          <td>{sc.stones[1]}</td>
        </tr>
        <tr>
          <td>Surrounded space</td>
          <td>{sc.territory[0]}</td>
          <td>{sc.territory[1]}</td>
        </tr>
        <tr>
          <td>Komi (White moves second)</td>
          <td>—</td>
          <td>{sc.komi}</td>
        </tr>
        <tr className="total">
          <td>Total</td>
          <td>{sc.total[0]}</td>
          <td>{sc.total[1]}</td>
        </tr>
      </tbody>
    </table>
  );
}

export function GoScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  size,
  onExit,
  online,
  coach = false,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  size: BoardSize;
  onExit: () => void;
  /** Remote room: the server referees and this device is one seat. */
  online?: OnlineHandle;
  coach?: boolean;
}) {
  const config = useMemo(() => ({ seats, options: { size }, timerOn, turnSeconds, soundFor }), [seats, size, timerOn, turnSeconds]);
  const game = useGame(goRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const legal = game.isHumanTurn ? legalPlacements(s) : [];
  const tip = coach && game.isHumanTurn ? coachTip(s, game.seat!) : null;

  const [banner, setBanner] = useState<{ text: string; key: number } | null>(null);
  useEffect(() => {
    const ev = game.session.lastEvents;
    const pass = ev.find((e) => e.kind === 'pass');
    const timeout = ev.find((e) => e.kind === 'timeout');
    const text =
      pass && !over
        ? `${profiles[pass.seat as number]!.name} passed. Pass too to end the game.`
        : timeout
          ? `Time's up — ${profiles[timeout.seat as number]!.name} loses the turn.`
          : null;
    if (!text) return;
    setBanner({ text, key: Date.now() });
    const id = setTimeout(() => setBanner(null), 2600);
    return () => clearTimeout(id);
  }, [game.session.lastEvents, profiles, over]);

  const badges: Record<number, string> = { 0: `Black · ${s.captured[0]} captured`, 1: `White · ${s.captured[1]} captured` };

  return (
    <main className="play theme-go">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← {coach ? 'Back' : 'Games'}
        </button>
        <h1>{coach ? 'Practice game' : `Go · ${size}×${size}`}</h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={game.seat} badges={badges} />
      <TurnTimer boardPulse remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over
          ? 'Game over'
          : game.isHumanTurn
            ? `${profiles[game.seat!]!.name} (${STONE[game.seat!]}), tap a point to place a stone`
            : `${profiles[game.seat!]!.name} is thinking…`}
      </p>
      {tip && tip.text && (
        <section className="coach small" aria-live="polite">
          <h2>Coach</h2>
          <p>{tip.text}</p>
        </section>
      )}
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <ScoreTable s={s} names={profiles.map((p) => p.name)} />
        <p className="result-sub">Small squares on the board show whose surrounded space each empty point counts for.</p>
      </ResultPanel>
      <div className="board-wrap">
        <GoBoard state={s} legal={legal} onPlay={(p) => game.humanMove(game.seat!, { kind: 'place', point: p })} hint={tip?.points} showOwner={over} />
        {banner && !over && (
          <div key={banner.key} className="banner" role="alert">
            {banner.text}
          </div>
        )}
      </div>
      {!over && (
        <div className="actions">
          <button className="secondary" disabled={!game.isHumanTurn} onClick={() => game.humanMove(game.seat!, { kind: 'pass' })}>
            Pass
          </button>
        </div>
      )}
    </main>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SoundName } from '../../ui/sound';
import type { SeatController } from '../../engine/session';
import type { OnlineHandle } from '../../online/useGame';
import { useGame } from '../../online/useGame';
import { PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import { fiveRules, SCORE_CARDS } from './rules';
import '../sprint-games.css';
import { PipFace } from '../../ui/PipDie';
import { Confetti } from '../../ui/Confetti';
import { play } from '../../ui/sound';

const soundFor = (event: GameEvent): SoundName => event.kind === 'win' ? 'win' : 'move';
export function FiveDiceScreen({ profiles, seats, timerOn, turnSeconds, onExit, online }: {
  profiles: PlayerProfile[]; seats: SeatController[]; timerOn: boolean; turnSeconds: number; onExit: () => void; online?: OnlineHandle;
}) {
  const config = useMemo(() => ({ seats, options: {}, timerOn, turnSeconds, soundFor }), [seats, timerOn, turnSeconds]);
  const game = useGame(fiveRules, config, false, online);
  const s = game.session.game;
  const status = game.session.status;
  const turnKey = s.turn + ':' + s.scores[s.turn]!.filter(value => value !== null).length;
  const [held, setHeld] = useState({ mask: 0, turnKey });
  const mask = s.rolls && held.turnKey === turnKey ? held.mask : 0;
  const canHold = game.isHumanTurn && s.rolls > 0 && s.rolls < 3;
  const scoreSeat = online?.mySeat ?? s.turn;
  const card = s.scores[scoreSeat]!;
  const canScore = game.isHumanTurn && s.rolls > 0 && s.turn === scoreSeat;
  const potentials = canScore ? SCORE_CARDS.map((row, i) => (card[i] === null ? row.score(s.dice) : -1)) : [];
  const bestPotential = Math.max(0, ...potentials);
  const fiveAlike = s.rolls > 0 && s.dice.length === 5 && s.dice.every((d) => d === s.dice[0]);
  const rollKey = `${turnKey}:${s.rolls}`;
  const cheered = useRef('');
  useEffect(() => {
    if (!fiveAlike || cheered.current === rollKey) return;
    cheered.current = rollKey;
    play('win', 'five-dice');
  }, [fiveAlike, rollKey]);
  const total = card.reduce<number>((sum, n) => sum + (n ?? 0), 0);
  const badges = Object.fromEntries(s.scores.map((scores, i) => [i, scores.reduce<number>((sum, n) => sum + (n ?? 0), 0) + ' pts']));
  return (
    <main className="play theme-dominoes sprint-game">
      <div className="play-bar"><button className="ghost" onClick={onExit}>← Games</button><h1>Five Dice</h1></div>
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={game.seat} badges={badges} />
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <ResultPanel status={status} profiles={profiles} onAgain={game.restart} onExit={onExit} />
      <section className="sprint-panel">
        <p className="sprint-turn" aria-live="polite">{status.kind !== 'playing' ? 'Scorecards complete' : profiles[s.turn]!.name + ' · Roll ' + s.rolls + ' of 3'}</p>
        {s.dice.length > 0 && (
          <div className="sprint-dice">
            {s.dice.map((value, i) => {
              const kept = Boolean(mask & (1 << i));
              return <button key={`${rollKey}:${i}:${kept ? 'h' : 'r'}`} className={`sprint-die five-die${kept ? '' : ' tumble'}`} aria-label={'Die ' + (i + 1) + ' showing ' + value + (kept ? ', held' : '')}
                aria-pressed={kept} disabled={!canHold}
                onClick={() => setHeld({ turnKey, mask: mask ^ (1 << i) })}><PipFace value={value} /></button>;
            })}
          </div>
        )}
        {fiveAlike && <p className="five-celebrate" role="status">Five Dice!</p>}
        <Confetti active={fiveAlike} />
        <div className="sprint-controls"><button className="primary" disabled={!game.isHumanTurn || s.rolls === 3 || mask === 31}
          onClick={() => game.humanMove(s.turn, { kind: 'roll', keep: mask })}>{s.rolls ? 'Roll unheld dice' : 'Roll five dice'}</button></div>
        {canHold && <p className="note">Tap dice to hold them, then roll again or score now.</p>}
      </section>
      <section className="sprint-panel">
        <h2>{profiles[scoreSeat]!.name}’s scorecard</h2>
        <div className="five-scores">
          {SCORE_CARDS.map((row, i) => (
            <button key={row.name} className={`five-score${canScore && card[i] === null && potentials[i] === bestPotential && bestPotential > 0 ? ' best' : ''}${canScore && card[i] === null && potentials[i] === 0 ? ' zero' : ''}`} disabled={!canScore || card[i] !== null}
              onClick={() => game.humanMove(s.turn, { kind: 'score', row: i })}>
              <span title={row.detail}><strong>{row.name}</strong></span>
              <b>{card[i] ?? (canScore ? row.score(s.dice) : '—')}</b>
            </button>
          ))}
        </div>
        <p className="five-total"><span>Total</span><span>{total}</span></p>
      </section>
    </main>
  );
}

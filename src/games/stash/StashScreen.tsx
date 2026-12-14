import { useMemo } from 'react';
import type { SeatController } from '../../engine/session';
import type { GameEvent } from '../../engine/types';
import type { OnlineHandle } from '../../online/useGame';
import { useGame } from '../../online/useGame';
import { PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { stashRules } from './rules';
import '../sprint-games.css';

const faceName = { L: 'Left', R: 'Right', S: 'Stash', '•': 'Keep' };
const soundFor = (e: GameEvent): SoundName => e.kind === 'win' ? 'win' : 'move';

export function StashScreen({ profiles, seats, timerOn, turnSeconds, onExit, online }: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
}) {
  const config = useMemo(() => ({ seats, options: {}, timerOn, turnSeconds, soundFor }), [seats, timerOn, turnSeconds]);
  const game = useGame(stashRules, config, false, online);
  const { cash, pot, turn, last } = game.session.game;
  const status = game.session.status;
  const winner = status.kind === 'won' ? status.winners[0] : undefined;
  const badges = Object.fromEntries(cash.map((value, i) => [i, value ? '$' + value : '$0 · waiting']));
  const rollCount = Math.min(3, cash[turn]!);
  const lastSeat = last?.seat ?? turn;
  const neighbors = { L: profiles[(lastSeat + cash.length - 1) % cash.length]!.name, R: profiles[(lastSeat + 1) % cash.length]!.name };

  return (
    <main className="play theme-dominoes sprint-game">
      <div className="play-bar"><button className="ghost" onClick={onExit}>← Games</button><h1>Left, Right, Stash It</h1></div>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <section className="stash-pot" aria-label="Stash Pot">
        <h2>Stash Pot</h2><strong>{'$' + pot}</strong><span>Play cash</span>
      </section>
      {winner !== undefined ? (
        <p className="sprint-turn" role="status">{profiles[winner]!.name} collects {'$' + (pot + cash[winner]!)} total, including {'$' + pot} from the pot.</p>
      ) : (
        <div className="sprint-controls">
          <p className="sprint-turn" aria-live="polite">{game.isHumanTurn ? 'Roll ' + rollCount + (rollCount === 1 ? ' die' : ' dice') + ', ' + profiles[turn]!.name : 'Waiting for ' + profiles[turn]!.name}</p>
          <button className="primary" disabled={!game.isHumanTurn} onClick={() => game.humanMove(turn, 'roll')}>Roll dice</button>
        </div>
      )}
      {last && (
        <section className="sprint-panel" aria-label="Last roll" aria-live="polite">
          <h2>{profiles[last.seat]!.name} rolled</h2>
          <div className="sprint-dice stash-roll" key={last.seat + last.faces.join('')}>{last.faces.map((face, i) => <span className="sprint-die" key={i} aria-label={faceName[face]}>{face}</span>)}</div>
          <ul className="stash-receipt">
            {last.faces.map((face, i) => <li key={i}>{face === '•' ? 'Kept $1' : face === 'S' ? '$1 to the Stash Pot' : '$1 to ' + neighbors[face]}</li>)}
          </ul>
        </section>
      )}
      <PlayerBar profiles={profiles} seats={seats} mySeat={online?.mySeat} active={game.seat} badges={badges} />
      <ResultPanel status={status} profiles={profiles} onAgain={game.restart} onExit={onExit} />
      <details className="sprint-panel"><summary>How to play</summary>
        <p>Start with $20 in play cash. Roll one die per dollar you have, up to three. Each die moves $1 left, right, into the Stash Pot, or stays with you on a dot.</p>
        <p>At $0 you skip turns, but you can receive cash and come back in. The last player with cash takes the pot and keeps their balance.</p>
      </details>
    </main>
  );
}

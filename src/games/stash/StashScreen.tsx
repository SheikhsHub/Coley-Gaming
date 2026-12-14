import { useMemo, useRef, useState, type CSSProperties } from 'react';
import type { SeatController } from '../../engine/session';
import type { GameEvent } from '../../engine/types';
import type { OnlineHandle } from '../../online/useGame';
import { useGame } from '../../online/useGame';
import { ResultPanel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import { colourHex, type PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { neighbor, stashRules, type StashMove } from './rules';
import '../sprint-games.css';

const FACE_NAME = { L: 'Left', R: 'Right', S: 'Stash', '•': 'Keep' };
const FACE_GLYPH = { L: '←', R: '→', S: '$', '•': '●' };
const soundFor = (event: GameEvent): SoundName | null => event.kind === 'win' ? 'win' : event.kind === 'cash' || event.kind === 'roll' ? 'move' : null;

export function StashScreen({ profiles, seats, turnSeconds, onExit, online }: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
}) {
  const config = useMemo(() => ({ seats, options: {}, timerOn: false, turnSeconds, soundFor }), [seats, turnSeconds]);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const game = useGame(stashRules, config, false, online);
  const { cash, pot, turn, last, delivered, round } = game.session.game;
  const status = game.session.status;
  const winner = status.kind === 'won' ? status.winners[0] : undefined;
  const rollCount = Math.min(3, cash[turn]!);
  const lastSeat = last?.seat ?? turn;
  const left = neighbor(turn, cash.length, 'L');
  const right = neighbor(turn, cash.length, 'R');
  const below = online && online.mySeat < cash.length ? online.mySeat : 0;
  const names = { L: profiles[neighbor(lastSeat, cash.length, 'L')]!.name, R: profiles[neighbor(lastSeat, cash.length, 'R')]!.name };
  const settled = delivered?.every(Boolean) ?? false;
  const enabled = game.isHumanTurn && !sending;

  async function act(move: StashMove) {
    if (!enabled || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    try {
      await game.humanMove(turn, move);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const position = (seat: number) => {
    const angle = 2 * Math.PI * (seat - below) / cash.length;
    return { x: `${50 + Math.sin(angle) * 36}%`, y: `${50 + Math.cos(angle) * 38}%` };
  };
  const cashEvent = game.session.lastEvents.find((event) => event.kind === 'cash');
  const face = cashEvent?.face;
  const origin = position(turn);
  const destination = face === 'S' ? { x: '50%', y: '50%' } : face === 'L' ? position(left) : position(right);

  return (
    <main className="play theme-dominoes sprint-game stash-game">
      <div className="play-bar"><button className="ghost" onClick={onExit}>← Games</button><h1>Left, Right, Stash It</h1></div>
      <section className="stash-table" aria-label="Stash table">
        <div className="stash-pot" aria-label="Stash Pot">
          <h2>Stash Pot</h2><strong>{'$' + pot}</strong><span>Play cash</span>
        </div>
        <ol className="stash-seats" aria-label="Seats around the table">
          {cash.map((value, i) => {
            const point = position(i);
            const relation = winner !== undefined ? null : i === turn ? 'Rolling' : i === left ? 'Left' : i === right ? 'Right' : null;
            const profile = profiles[i]!;
            const style = {
              '--stash-x': point.x,
              '--stash-y': point.y,
              '--seat': colourHex(profile.colour),
            } as CSSProperties;
            return (
              <li key={i} className="stash-seat" style={style} aria-current={winner === undefined && i === turn ? 'true' : undefined}>
                <div className="stash-seat-title">
                  <Icon id={profile.icon} size={23} />
                  <strong>{profile.name}</strong>
                </div>
                <span key={value} className="stash-balance bump">{'$' + value}</span>
                <span className="stash-position">{relation ?? (value === 0 ? 'Waiting' : seats[i]?.kind === 'computer' ? 'Computer' : '')}</span>
              </li>
            );
          })}
        </ol>
        {(face === 'L' || face === 'R' || face === 'S') && (
          <span key={`${round}-${cashEvent?.die}`} className="stash-cash-flight" aria-hidden
            style={{ '--from-x': origin.x, '--from-y': origin.y, '--to-x': destination.x, '--to-y': destination.y } as CSSProperties}>$1</span>
        )}
      </section>
      {winner !== undefined ? (
        <div className="stash-winner" role="status">
          <span className="dash-label">Last one holding cash</span>
          <strong>{profiles[winner]!.name} takes the pot</strong>
          <span className="stash-winner-amount">{'$' + (pot + cash[winner]!)}</span>
          <small>{'$' + pot} from the pot plus {'$' + cash[winner]!} in hand</small>
        </div>
      ) : (
        <div className="sprint-controls">
          <p className="sprint-turn" aria-live="polite">
            {delivered
              ? game.isHumanTurn ? settled ? 'Every die is handled.' : 'Tap each die to hand over or keep $1.'
                : `${profiles[turn]!.name} is handling their roll.`
              : `${profiles[turn]!.name} to roll ${rollCount} ${rollCount === 1 ? 'die' : 'dice'}`}
          </p>
          {!delivered && <button className="primary" disabled={!enabled} onClick={() => void act('roll')}>Roll dice</button>}
        </div>
      )}
      {last && (
        <section className="sprint-panel" aria-label="Last roll">
          <h2>{profiles[last.seat]!.name} rolled</h2>
          <ul className="stash-roll stash-dice-grid" key={round ?? `${last.seat}-${last.faces.join('')}`}>
            {last.faces.map((face, die) => {
              const done = !delivered || delivered[die];
              const label = face === '•' ? 'Keep $1' : face === 'S' ? 'Stash $1' : `Give $1 ${FACE_NAME[face].toLowerCase()}`;
              const detail = face === '•' ? null : face === 'S' ? 'Stash Pot' : names[face];
              return (
                <li key={die} className={done ? 'stash-die-done' : undefined}>
                  <span className={`sprint-die stash-face stash-face-${face === '•' ? 'keep' : face}`} aria-label={FACE_NAME[face]}>
                    <b aria-hidden>{FACE_GLYPH[face]}</b><small aria-hidden>{FACE_NAME[face]}</small>
                  </span>
                  {done ? <span className="stash-die-result" role="status">
                    {face === '•' ? 'Kept $1' : face === 'S' ? 'Stashed $1' : 'Gave $1'}
                    {detail && <small>{detail}</small>}
                  </span> : (
                    <button className={face === 'S' ? 'primary' : 'secondary'} disabled={!enabled}
                      onClick={() => void act({ kind: 'deliver', die })}>
                      {label}{detail && <small>{detail}</small>}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {settled && <button className="primary stash-end-turn" disabled={!enabled}
            onClick={() => void act('end-turn')}>End turn</button>}
        </section>
      )}
      <ResultPanel status={status} profiles={profiles} onAgain={game.restart} onExit={onExit} />
      <details className="sprint-panel"><summary>How to play</summary>
        <p>Start with $20 in play cash. Roll one die per dollar you have, up to three. Tap each die to give $1 left, give $1 right, put $1 in the Stash Pot, or keep $1 on a dot. End your turn when you’re ready.</p>
        <p>At $0 you skip turns, but you can receive cash and come back in. The last player with cash takes the pot and keeps their balance.</p>
      </details>
    </main>
  );
}

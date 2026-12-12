import { useEffect, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import { useOnlineGame, type OnlineHandle } from '../../online/useOnlineGame';
import { playLb } from './audio';
import { Phone } from './LowBatteryScreen';
import { ABC, LB_CFG, VOWELS, hotSeat, seatTag, solveValue, vowelCost, canBuyVowel, type LbSound } from './rules';
import { LBR_SOLVE_MS, turnMs, type LbRoomMove, type LbRoomState } from './room';

const SHAPES = ['◆', '●', '▲'];
const SOUNDS = new Set<string>(['startup', 'letter', 'drain', 'lowbatt', 'phonedead', 'charge', 'buzz', 'wrong', 'lockout', 'stamp', 'whoosh', 'drumroll']);

/** Low Battery in a room: the computer is the Game Master; this is one player's phone. */
export function LowBatteryRoomScreen({
  profiles,
  onExit,
  online,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online: OnlineHandle;
}) {
  const names = profiles.map((p) => p.name);
  const game = useOnlineGame<LbRoomState, LbRoomMove>(online, () => null);
  const rs = game.session.game as LbRoomState;
  const s = rs.g;
  const me = online.mySeat;
  const over = game.session.status.kind !== 'playing';
  const [text, setText] = useState('');

  // The original synth sounds, from the server's events.
  const events = game.session.lastEvents as GameEvent[];
  useEffect(() => {
    playLb(events.map((e) => e.kind).filter((k): k is LbSound => SOUNDS.has(k)));
  }, [events]);
  useEffect(() => setText(''), [s.phase, s.solver]);

  const c = LB_CFG[s.level];
  const hot = hotSeat(s);
  const myTurn = s.phase === 'play' && s.turn === me;
  const solving = s.phase === 'solve' && s.solver === me;
  const head = `${s.sudden ? 'Sudden death' : `${s.r + 1} of ${s.rounds}`}: ${s.cat}`;
  const status =
    s.phase === 'ready'
      ? `Powering on… ${names[s.turn]} calls first.`
      : s.phase === 'play'
        ? myTurn ? 'Your turn: call a letter, or buzz to solve.' : `${names[s.turn]} is calling a letter. Buzz any time to solve.`
        : s.phase === 'solve'
          ? solving ? 'Type the whole phrase.' : `${names[s.solver!]} is solving…`
          : s.phase === 'solved'
            ? `${names[s.res!.who!]} solved it for ${s.res!.v}.`
            : s.phase === 'dead'
              ? 'Battery dead. Nobody scores.'
              : '';
  const tried = rs.tried && rs.tried.text && !rs.tried.ok && s.phase === 'play' ? `${names[rs.tried.seat]} tried “${rs.tried.text}”: wrong.` : '';

  return (
    <main className="play theme-lowbattery">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Low Battery</h1>
      </div>

      <ul className="dm-seats">
        {profiles.map((pr, i) => {
          const tag = seatTag(s, i);
          return (
            <li key={i} className={`dm-seat lb-seat ${hot === i && !over ? 'active' : ''} ${s.locked[i] && tag === 'Locked out' ? 'out' : ''}`} style={seatStyle(pr)}>
              <span className="seat-badge small">
                <Icon id={pr.icon} size={18} />
              </span>
              <span className="dm-seat-text">
                <span className="chip-name">
                  {SHAPES[i]} {pr.name}
                  {i === me ? ' (you)' : ''}
                </span>
                <span className="chip-sub">{s.scores[i]}</span>
                {!over && tag && (hot === i ? <TurnTag text={i === me && tag === 'Calling' ? 'Your turn' : tag} /> : <span className="lb-tag">{tag}</span>)}
              </span>
            </li>
          );
        })}
      </ul>

      {!over && <TurnTimer remaining={game.remaining} total={turnMs(rs)} />}

      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {!over && (
        <>
          <Phone s={s} names={names} />
          <p className="turn-line lb-status" aria-live="polite">
            {status}
          </p>
          {(s.notice || tried) && <p className="lb-notice" role="status">{tried || s.notice}</p>}
          {game.error && <p className="lb-notice" role="alert">{game.error}</p>}

          <section className="lb-gm" aria-label="Your controls">
            <span className="ff-kicker">{head}</span>
            <p className="lb-meta">
              Solve now {solveValue(s)} | Vowels −{vowelCost(s)}{!canBuyVowel(s, me) ? ' (not at −100)' : ''}
            </p>

            {s.phase === 'play' && !s.locked[me] && (
              <button className="primary lb-big lb-buzzme" onClick={() => game.humanMove(me, { kind: 'buzz' })}>
                🔔 Buzz to solve for {solveValue(s)}
              </button>
            )}
            {s.phase === 'play' && s.locked[me] && <p className="lb-meta">You are locked out until the next letter lights up.</p>}

            {myTurn && (
              <div className="lb-kb" role="group" aria-label="Call a letter">
                {ABC.split('').map((ch) => {
                  const used = s.called.includes(ch);
                  const hit = used && !s.missed.includes(ch);
                  return (
                    <button key={ch} className={`${VOWELS.includes(ch) ? 'v' : ''} ${used ? (hit ? 'hit' : 'miss') : ''}`} disabled={used || (VOWELS.includes(ch) && !canBuyVowel(s, me))} onClick={() => game.humanMove(me, { kind: 'letter', ch })} aria-label={`${ch}${VOWELS.includes(ch) ? ' (vowel)' : ''}`}>
                      {ch}
                    </button>
                  );
                })}
              </div>
            )}

            {solving && (
              <form
                className="lb-own"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (text.trim()) game.humanMove(me, { kind: 'solve', text });
                }}
              >
                <input type="text" maxLength={90} placeholder="Type the whole phrase" value={text} onChange={(e) => setText(e.target.value)} aria-label="Your solve" autoComplete="off" autoFocus />
                <button className="lb-good lb-big" type="submit" disabled={!text.trim()}>
                  Solve for {solveValue(s)}
                </button>
                <p className="lb-meta">You have {LBR_SOLVE_MS / 1000} seconds. Wrong: −{c.v / 2}, a bar drains and you are locked out.</p>
              </form>
            )}
          </section>
        </>
      )}
    </main>
  );
}

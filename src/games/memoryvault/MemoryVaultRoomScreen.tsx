import { useEffect, useState, type ReactNode } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTag, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import { useOnlineGame, type OnlineHandle } from '../../online/useOnlineGame';
import { playLb } from '../lowbattery/audio';
import { Blank, MV_SOUND, Pic } from './MemoryVaultScreen';
import { MV_TIER, MV_TYPES, answerOf, catTitle, picSrc, valueOf, type MvSound } from './rules';
import { MVR_ANSWER_MS, turnMs, type MvRoomMove, type MvRoomState } from './room';

const SHAPES = ['◆', '●', '▲'];

/** Memory Vault in a room: the computer is the Game Master; this is one player's phone. */
export function MemoryVaultRoomScreen({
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
  const game = useOnlineGame<MvRoomState, MvRoomMove>(online, () => null);
  const rs = game.session.game as MvRoomState;
  const s = rs.g;
  const c = s.cur;
  const me = online.mySeat;
  const over = game.session.status.kind !== 'playing';
  const [text, setText] = useState('');

  const events = game.session.lastEvents as GameEvent[];
  useEffect(() => {
    playLb(events.map((e) => e.kind).filter((k): k is MvSound => k in MV_SOUND).map((k) => MV_SOUND[k]));
  }, [events]);
  useEffect(() => setText(''), [s.phase, s.buzz, s.idx]);

  const t = MV_TYPES[c.type];
  const v = valueOf(s);
  const answering = s.phase === 'buzz' && s.buzz === me;
  const hot = s.phase === 'buzz' ? s.buzz : null;

  let cells: ReactNode[] = [];
  if (s.phase === 'study') cells = c.pics.map((p) => <Pic key={p[1]} p={p} />);
  else if (s.phase === 'reveal' || s.phase === 'done') cells = c.pics.map((p, i) => <Pic key={p[1]} p={p} cls={i === c.k || (c.type === 'swap' && i === c.k2) ? 'hit' : 'dim'} />);
  else if (rs.cells) cells = rs.cells.map((x, i) => ('pic' in x ? <Pic key={x.pic[1]} p={x.pic} /> : <Blank key={`b${i}`} cls={x.ask ? 'ask' : undefined} label={x.blank} />));

  const head =
    s.phase === 'study' ? '👀 Study! The vault closes soon' : s.phase === 'reveal' ? `Answer: ${answerOf(c)}` : `${t.title} · ${s.steal ? `steal for +${v / 2}` : v}`;
  const tried = rs.tried && !rs.tried.ok && (s.phase === 'quiz' || s.phase === 'reveal') ? `${names[rs.tried.seat]} ${rs.tried.text ? `said “${rs.tried.text}”: wrong.` : 'ran out of time.'}` : '';
  const status =
    s.phase === 'ready'
      ? 'The vault opens in a moment.'
      : s.phase === 'study'
        ? 'Remember every picture.'
        : s.phase === 'quiz'
          ? s.locked[me] ? 'You are out for this card.' : t.ask
          : s.phase === 'buzz'
            ? answering ? (c.type === 'swap' ? 'Type both names.' : 'Type the name.') : `${names[s.buzz!]} ${s.steal ? 'is stealing' : 'buzzed'}…`
            : s.phase === 'reveal'
              ? s.won !== null ? `${names[s.won]} got it.` : s.notice || 'Nobody got it.'
              : '';

  return (
    <main className="play theme-memoryvault">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Memory Vault</h1>
      </div>

      <ul className="dm-seats">
        {profiles.map((pr, i) => (
          <li key={i} className={`dm-seat lb-seat ${hot === i && !over ? 'active' : ''} ${s.locked[i] ? 'out' : ''}`} style={seatStyle(pr)}>
            <span className="seat-badge small">
              <Icon id={pr.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">
                {SHAPES[i]} {pr.name}
                {i === me ? ' (you)' : ''}
              </span>
              <span className="chip-sub">{s.scores[i]}</span>
              {!over && hot === i && <TurnTag text={i === me ? 'Your answer' : 'Answering'} />}
              {!over && s.locked[i] && (s.phase === 'quiz' || s.phase === 'buzz') && <span className="lb-tag">Out</span>}
            </span>
          </li>
        ))}
      </ul>

      {!over && <TurnTimer remaining={game.remaining} total={turnMs(rs)} />}

      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {!over && (
        <>
          {s.phase === 'ready' ? (
            <div className="mv-splash">
              <div className="mv-k">
                {s.sudden ? '⚡ Sudden death' : `Card ${s.idx + 1} of ${s.types.length}`} · {catTitle(c.cat)}
              </div>
              <div className="mv-big">🧠 {t.title}</div>
              <div className="mv-sub">
                Study nine pictures for {s.study} seconds · worth {v} ({MV_TIER[v]})
              </div>
              <div className="mv-preload" aria-hidden="true">
                {c.pics.map((p) => (
                  <img key={p[1]} src={picSrc(p)} alt="" />
                ))}
              </div>
            </div>
          ) : (
            <div className="mv-wrap">
              <div className="mv-head">{head}</div>
              <div className="mv-grid">{cells}</div>
            </div>
          )}

          <p className="turn-line lb-status" aria-live="polite">
            {status}
          </p>
          {tried && <p className="lb-notice" role="status">{tried}</p>}
          {game.error && <p className="lb-notice" role="alert">{game.error}</p>}

          <section className="lb-gm" aria-label="Your controls">
            {s.phase === 'quiz' && !s.locked[me] && (
              <button className="primary lb-big lb-buzzme" onClick={() => game.humanMove(me, { kind: 'buzz' })}>
                🔔 Buzz for {s.steal ? `+${v / 2}` : v}
              </button>
            )}
            {answering && (
              <form
                className="lb-own"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (text.trim()) game.humanMove(me, { kind: 'answer', text });
                }}
              >
                <input
                  type="text"
                  maxLength={80}
                  placeholder={c.type === 'swap' ? 'Both names, e.g. Cat and Dog' : 'The name'}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  aria-label="Your answer"
                  autoComplete="off"
                  autoFocus
                />
                <button className="lb-good lb-big" type="submit" disabled={!text.trim()}>
                  Answer
                </button>
                <p className="lb-meta">
                  You have {MVR_ANSWER_MS / 1000} seconds. Small typos are fine. Wrong: −{v / 2}.
                </p>
              </form>
            )}
          </section>
        </>
      )}
    </main>
  );
}

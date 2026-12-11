import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { LISTS } from './lists';
import { MIN_BID, bidProveRules, canMove, listOf, maxBid, type RoundResult } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'hit' || e.kind === 'locked' ? 'move' : e.kind === 'miss' ? 'timeout' : e.kind === 'settled' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

export function BidProveScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  rounds,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  rounds: number;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<RoundResult | null>(null);
  const [bid, setBid] = useState(3);
  const [text, setText] = useState('');
  const config = useMemo(() => ({ seats, options: { rounds }, timerOn, turnSeconds, soundFor }), [seats, rounds, timerOn, turnSeconds]);
  const game = useGame(bidProveRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  const lastKey = s.last ? `${s.last.list}:${s.round}:${s.result.kind}` : null;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (s.last && lastKey !== seen.current) {
      seen.current = lastKey;
      setShown(s.last);
    }
  }, [s.last, lastKey]);
  useEffect(() => {
    if (!online || !shown || over) return;
    const t = setTimeout(() => setShown(null), 5000);
    return () => clearTimeout(t);
  }, [online, shown, over]);

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const actor: Seat | null = online ? (canMove(s, online.mySeat) ? online.mySeat : null) : game.isHumanTurn && game.seat !== null ? game.seat : null;
  const l = listOf(s);
  const top = maxBid(l);
  useEffect(() => setBid(Math.min(3, top)), [s.round, actor, top]);
  useEffect(() => setText(''), [s.round, s.phase]);
  const shared = !online && humans.length > 1;
  const sub = (i: number) => (s.phase === 'bid' ? (s.order.includes(i) ? 'bid locked 🔒' : 'thinking…') : s.holder === i ? `proving ${s.bid}` : 'watching');

  const line = over
    ? 'Game over'
    : shown
      ? shown.ok
        ? `${names[shown.holder]} proved it!`
        : `${names[shown.holder]} fell short`
      : s.phase === 'bid'
        ? actor !== null
          ? `${names[actor]}, how many can you name?${shared ? ' (Everyone else, look away!)' : ''}`
          : 'Bid locked. Waiting for the others…'
        : actor !== null
          ? `${shared ? `${names[actor]}, ` : ''}name ${s.bid - s.found.length} more!`
          : `${names[s.holder!]} is proving ${s.bid}`;

  const submit = () => {
    if (actor === null || !text.trim()) return;
    game.humanMove(actor, { kind: 'name', text, round: s.round });
    setText('');
  };

  return (
    <main className="play theme-bidprove">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Bid &amp; Prove</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((p, i) => (
          <li key={i} className={`dm-seat ${!over && !shown && canMove(s, i) ? 'active' : ''}`} style={seatStyle(p)}>
            <span className="seat-badge small">
              <Icon id={p.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">{p.name}</span>
              <span className="chip-sub">
                {s.scores[i]}
                {over || shown ? '' : ` · ${sub(i)}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {shown ? (
        <RoundCard r={shown} names={names} onNext={over ? undefined : () => setShown(null)} online={!!online} />
      ) : (
        !over && (
          <>
            <section className="ff-card bp-card">
              <p className="ff-kicker">
                Topic {s.round + 1} of {s.rounds} · {l.cat} · {l.answers.length} on our list
              </p>
              <p className="ff-claim">{l.topic}</p>
              {l.note && <p className="ff-stakes">{l.note}</p>}
              {s.phase === 'prove' && (
                <>
                  <div className="bp-meter" aria-label={`${s.found.length} of ${s.bid}`}>
                    {Array.from({ length: s.bid }, (_, i) => (
                      <i key={i} className={i < s.found.length ? 'on' : ''} />
                    ))}
                  </div>
                  <ul className="bp-found">
                    {s.found.map((i) => (
                      <li key={i}>{l.answers[i]}</li>
                    ))}
                  </ul>
                  {s.misses.length > 0 && <p className="bp-misses">Not on the list: {s.misses.join(', ')}</p>}
                </>
              )}
            </section>
            {actor !== null && s.phase === 'bid' && (
              <section className="tc-picker">
                <p className="tc-year">{bid}</p>
                <div className="tc-nudges bp-nudges">
                  <button onClick={() => setBid((b) => Math.max(MIN_BID, b - 1))} disabled={bid <= MIN_BID}>
                    −1
                  </button>
                  <button onClick={() => setBid((b) => Math.min(top, b + 1))} disabled={bid >= top}>
                    +1
                  </button>
                </div>
                <p className="ff-stakes">
                  Prove it: +{bid * 100} · fall short: the others share {bid * 50}
                </p>
                <button className="primary tc-lock" onClick={() => game.humanMove(actor, { kind: 'bid', n: bid })}>
                  I can name {bid}
                </button>
              </section>
            )}
            {actor !== null && s.phase === 'prove' && (
              <form
                className="rm-answer"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type an answer, press Enter" aria-label="Answer" maxLength={60} autoComplete="off" autoCapitalize="off" autoFocus />
                <div className="rm-buttons">
                  <button type="submit" className="primary" disabled={!text.trim()}>
                    Add
                  </button>
                  <button type="button" className="rm-pass" onClick={() => game.humanMove(actor, { kind: 'stop' })}>
                    I’m stuck
                  </button>
                </div>
              </form>
            )}
          </>
        )
      )}
    </main>
  );
}

function RoundCard({ r, names, onNext, online }: { r: RoundResult; names: string[]; onNext?: () => void; online: boolean }) {
  const l = LISTS[r.list]!;
  return (
    <section className="ff-card bp-card reveal" aria-live="polite">
      <p className="ff-kicker">The list · {l.cat}</p>
      <p className="ff-claim">{l.topic}</p>
      <p className={`ff-stamp ${r.ok ? 'fact' : 'fib'}`}>
        {r.found.length} / {r.bid}
      </p>
      <ul className="bp-all">
        {l.answers.map((a, i) => (
          <li key={i} className={r.found.includes(i) ? 'on' : ''}>
            {a}
          </li>
        ))}
      </ul>
      <ul className="ff-results">
        {r.gains.map((g, i) =>
          g > 0 ? (
            <li key={i} className="ok">
              {names[i]} +{g}
            </li>
          ) : null,
        )}
      </ul>
      <p className="ff-stakes">Bids: {r.bids.map((b, i) => `${names[i]} ${b ?? '–'}`).join(' · ')}</p>
      {onNext && (
        <button className="primary" onClick={onNext}>
          {online ? 'Got it' : 'Next topic'}
        </button>
      )}
    </section>
  );
}

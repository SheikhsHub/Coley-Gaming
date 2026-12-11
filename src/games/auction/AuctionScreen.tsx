import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { QUESTIONS } from './questions';
import {
  MAX_ANSWER,
  OPENING,
  atOf,
  auctionRules,
  canMove,
  capOf,
  categoryOf,
  isGrand,
  isMystery,
  nextBid,
  questionOf,
  type AuctionLevel,
  type LotResult,
  type PackOption,
} from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'raise' || e.kind === 'locked' ? 'move' : e.kind === 'sold' ? 'capture' : e.kind === 'miss' ? 'timeout' : e.kind === 'win' ? 'win' : null;
}

export function AuctionScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  lots,
  pack,
  level,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  lots: number;
  pack: PackOption;
  level: AuctionLevel;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<LotResult | null>(null);
  const [text, setText] = useState('');
  const config = useMemo(() => ({ seats, options: { lots, pack, level }, timerOn, turnSeconds, soundFor }), [seats, lots, pack, level, timerOn, turnSeconds]);
  const game = useGame(auctionRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  const lastKey = s.last ? `${s.last.question}:${s.idx}:${s.result.kind}` : null;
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
  const at = atOf(s);
  useEffect(() => setText(''), [at, actor]);
  const shared = !online && humans.length > 1;
  const q = questionOf(s);
  const sold = s.phase !== 'bid';
  const mystery = isMystery(s) && !sold;
  const grand = isGrand(s);
  const bid = nextBid(s);
  const canRaise = actor !== null && bid <= capOf(s, actor);
  const status = (i: number) =>
    s.phase === 'bid'
      ? s.passed.includes(i)
        ? 'passed'
        : s.top === i
          ? `top bid ${s.bid}`
          : i === s.turn
            ? 'bidding…'
            : ''
      : s.phase === 'answer'
        ? i === s.top
          ? `bought for ${s.bid}`
          : ''
        : i === s.top
          ? 'missed'
          : s.order.includes(i)
            ? 'locked in 🔒'
            : 'stealing…';

  const line = over
    ? 'Game over'
    : shown
      ? 'Sold!'
      : actor !== null
        ? s.phase === 'bid'
          ? `${names[actor]}, raise or pass?`
          : s.phase === 'answer'
            ? `${names[actor]}, you bought it. Answer for ${grand ? s.bid * 2 : s.bid}!`
            : `${names[actor]}, steal for ${Math.round(s.bid / 2)}? A wrong steal costs the same.${shared ? ' (Everyone else, look away!)' : ''}`
        : s.phase === 'bid'
          ? `${names[s.turn]} is bidding…`
          : s.phase === 'answer'
            ? `${names[s.top!]} is answering…`
            : online && s.order.includes(online.mySeat)
              ? 'Locked in. Waiting for the others…'
              : 'The others can steal…';

  return (
    <main className="play theme-auction">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Auction House</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((pr, i) => (
          <li key={i} className={`dm-seat ${canMove(s, i) && !over ? 'active' : ''}`} style={seatStyle(pr)}>
            <span className="seat-badge small">
              <Icon id={pr.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">
                {pr.name}
                {!over && !shown && s.phase === 'bid' && i === s.hot ? ' 🔥' : ''}
              </span>
              <span className="chip-sub">
                {s.scores[i]}
                {over || shown || !status(i) ? '' : ` · ${status(i)}`}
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
        <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {shown ? (
        <LotCard r={shown} names={names} onNext={over ? undefined : () => setShown(null)} online={!!online} />
      ) : (
        !over && (
          <>
            <section className={`ff-card ah-card ${grand ? 'grand' : ''}`}>
              <p className="ff-kicker">
                Lot {s.idx + 1} of {s.total}
                {grand ? ' · Grand Lot, pays double!' : isMystery(s) ? ' · Mystery Lot' : ''}
              </p>
              <p className="ah-cat">{mystery ? '❓ Mystery category' : categoryOf(q)}</p>
              {sold ? (
                <p className="ff-claim">{q.q}</p>
              ) : (
                <p className="ah-bid">
                  {s.top === null ? `Opening bid ${OPENING[s.level]}` : `${names[s.top]} bids ${s.bid}`}
                </p>
              )}
              {s.phase === 'bid' && <p className="ff-stakes">Nobody bids? {names[s.hot]} 🔥 is stuck with it at {OPENING[s.level]}.</p>}
              {s.phase === 'steal' && <p className="ff-stakes">{names[s.top!]} {s.answer ? `said “${s.answer}”` : 'ran out of time'}: −{s.bid}</p>}
            </section>
            {actor !== null && s.phase === 'bid' && (
              <div className="ah-actions">
                <button className="primary" disabled={!canRaise} onClick={() => game.humanMove(actor, { kind: 'raise', at })}>
                  {s.top === null ? `Open at ${bid}` : `Raise to ${bid}`}
                </button>
                <button className="rm-pass" onClick={() => game.humanMove(actor, { kind: 'pass', at })}>
                  Pass
                </button>
                {!canRaise && <p className="ah-note">That’s more than you can bid (your score plus {2 * OPENING[s.level]}).</p>}
              </div>
            )}
            {actor !== null && s.phase !== 'bid' && (
              <form
                className="rm-answer"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!text.trim()) return;
                  game.humanMove(actor, s.phase === 'answer' ? { kind: 'answer', text, at } : { kind: 'steal', text, at });
                }}
              >
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={s.phase === 'answer' ? 'Your answer' : 'Your secret steal'}
                  aria-label="Your answer"
                  maxLength={MAX_ANSWER}
                  autoComplete="off"
                />
                <div className="rm-buttons">
                  <button type="submit" className="primary" disabled={!text.trim()}>
                    {s.phase === 'answer' ? 'Answer' : 'Steal'}
                  </button>
                  {s.phase === 'steal' && (
                    <button type="button" className="rm-pass" onClick={() => game.humanMove(actor, { kind: 'skip', at })}>
                      No steal
                    </button>
                  )}
                </div>
              </form>
            )}
          </>
        )
      )}
    </main>
  );
}

function LotCard({ r, names, onNext, online }: { r: LotResult; names: string[]; onNext?: () => void; online: boolean }) {
  const q = QUESTIONS[r.question]!;
  return (
    <section className="ff-card ah-card reveal" aria-live="polite">
      <p className="ff-kicker">
        {r.grand ? 'Grand Lot' : 'Sold'} · {categoryOf(q)}
      </p>
      <p className="ff-claim">{q.q}</p>
      <p className="tc-stamp ah-answer">{q.a}</p>
      <ul className="ff-results">
        <li className={r.right ? 'ok' : 'no'}>
          {names[r.buyer]} {r.forced ? 'was stuck with it' : `bought it for ${r.bid}`}
          {r.right ? ` and got it: +${r.gains[r.buyer]}` : `${r.answer ? `, said “${r.answer}”` : ', ran out of time'}: −${r.bid}`}
        </li>
        {r.steals.map((t, i) =>
          !t ? null : (
            <li key={i} className={r.gains[i]! > 0 ? 'ok' : r.gains[i]! < 0 ? 'no' : ''}>
              {names[i]} tried “{t}”{r.gains[i]! > 0 ? `: stolen! +${r.gains[i]}` : r.gains[i]! < 0 ? `: −${-r.gains[i]!}` : ': right, but too late'}
            </li>
          ),
        )}
      </ul>
      {onNext && (
        <button className="primary" onClick={onNext}>
          {online ? 'Got it' : 'Next lot'}
        </button>
      )}
    </section>
  );
}

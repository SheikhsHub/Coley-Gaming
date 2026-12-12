import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle, useNewMatch, TurnTag, turnLabel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { PUZZLES, canMove, choicesOf, isLast, isSudden, puzzleOf, thinkRules, valueOf, type ThinkResult } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'miss' ? 'timeout' : e.kind === 'solved' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

/** The puzzle art is a generated SVG string; show it as an image so nothing in it can run. */
function Art({ svg, label }: { svg: string; label: string }) {
  if (!svg) return null;
  return <img className="tt-art" src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} alt={label} />;
}

export function ThinkScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  puzzles,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  puzzles: number;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<ThinkResult | null>(null);
  const [text, setText] = useState('');
  const config = useMemo(() => ({ seats, options: { puzzles }, timerOn, turnSeconds, soundFor }), [seats, puzzles, timerOn, turnSeconds]);
  const game = useGame(thinkRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  const lastKey = s.last ? `${s.last.puzzle}:${s.idx}:${s.result.kind}` : null;
  const seen = useRef<string | null>(null);
  /** Clears everything that belongs to one match. */
  const newMatch = () => {
    setShown(null);
    seen.current = null; setText('');
  };
  useNewMatch(over, newMatch);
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
  useEffect(() => setText(''), [s.idx, actor]);
  const p = puzzleOf(s);
  const value = valueOf(s);
  const choices = choicesOf(p);
  const shared = !online && humans.length > 1;
  const status = (i: number) => (!s.inPlay.includes(i) ? 'sits out' : s.out.includes(i) ? 'out ✗' : s.passed.includes(i) ? 'passed' : 'looking…');
  const me = online?.mySeat;

  const line = over
    ? 'Game over'
    : shown
      ? shown.winner === null
        ? 'Nobody got it'
        : `${names[shown.winner]} got it!`
      : actor !== null
        ? `${shared ? `${names[actor]}: ` : ''}look closely, then answer`
        : me !== undefined && s.out.includes(me)
          ? 'Wrong answer. You sit out this puzzle.'
          : me !== undefined && s.passed.includes(me)
            ? 'Waiting for the others…'
            : 'Looking…';

  const submit = () => {
    if (actor === null || !text.trim()) return;
    game.humanMove(actor, { kind: 'answer', text, at: s.idx });
    setText('');
  };

  const movers = profiles.flatMap((_, i) => (canMove(s, i) ? [i] : []));
  const soleMover = movers.length === 1 ? movers[0] : null;

  return (
    <main className="play theme-thinktwice">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Think Twice</h1>
      </div>
      {/* A gold turn label only when exactly one player may act (not while everyone answers at once). */}
      <ul className="dm-seats">
        {profiles.map((pr, i) => (
          <li key={i} className={`dm-seat ${!over && !shown && canMove(s, i) ? 'active' : ''}`} style={seatStyle(pr)}>
            <span className="seat-badge small">
              <Icon id={pr.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">{pr.name}</span>
              <span className="chip-sub">
                {s.scores[i]}
                {over || shown ? '' : ` · ${status(i)}`}
              </span>
              {!over && !shown && soleMover === i && <TurnTag text={turnLabel(i, seats, online?.mySeat)} />}
            </span>
          </li>
        ))}
      </ul>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart ? () => { newMatch(); game.restart?.(); } : undefined} onExit={onExit}>
        <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {shown ? (
        <Revealed r={shown} names={names} onNext={over ? undefined : () => setShown(null)} online={!!online} />
      ) : (
        !over && (
          <>
            <section className="ff-card tt-card">
              <p className="ff-kicker">
                {isSudden(s) ? 'Sudden death' : isLast(s) ? `Last puzzle · double` : `Puzzle ${s.idx + 1} of ${s.total}`} · {p.category} · {value}
              </p>
              <Art svg={p.art} label="Puzzle picture" />
              <p className="tt-question">{p.instructions}</p>
              <p className="ff-stakes">
                Right: +{value} · wrong: −{value / 2}, and you sit out
              </p>
              {s.misses.length > 0 && (
                <ul className="rm-misses">
                  {s.misses.map((m, i) => (
                    <li key={i}>
                      {names[m.seat]}: “{m.guess}” ✗
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {actor !== null && choices && (
              <div className="tt-choices" role="group" aria-label="Choose an answer">
                {choices.map((c) => (
                  <button key={c.value + c.label} type="button" className={`tt-choice ${choices.length > 4 || choices.some((x) => x.label.length > 14) ? '' : 'big'}`} onClick={() => game.humanMove(actor, { kind: 'answer', text: c.value, at: s.idx })}>
                    {c.label}
                  </button>
                ))}
                <button type="button" className="rm-pass tt-pass" onClick={() => game.humanMove(actor, { kind: 'pass', at: s.idx })}>
                  Pass
                </button>
              </div>
            )}
            {actor !== null && !choices && (
              <form
                className="rm-answer"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your answer" aria-label="Your answer" maxLength={80} autoComplete="off" autoCapitalize="off" />
                <div className="rm-buttons">
                  <button type="submit" className="primary" disabled={!text.trim()}>
                    Answer
                  </button>
                  <button type="button" className="rm-pass" onClick={() => game.humanMove(actor, { kind: 'pass', at: s.idx })}>
                    Pass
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

function Revealed({ r, names, onNext, online }: { r: ThinkResult; names: string[]; onNext?: () => void; online: boolean }) {
  const p = PUZZLES[r.puzzle]!;
  return (
    <section className="ff-card tt-card reveal" aria-live="polite">
      <p className="ff-kicker">
        {r.sudden ? 'Sudden death' : r.last ? 'Last puzzle' : 'The answer'} · {p.category}
      </p>
      <Art svg={p.reveal} label="Puzzle picture with the answer marked" />
      <p className="tt-question">{p.instructions}</p>
      <p className="rm-stamp">{p.answer}</p>
      <p className="tt-why">{p.explanation}</p>
      <ul className="ff-results">
        {r.winner !== null && (
          <li className="ok">
            {names[r.winner]} +{r.gain}
          </li>
        )}
        {r.misses.map((m, i) => (
          <li key={i} className="no">
            {names[m.seat]} said “{m.guess}” −{r.penalty}
          </li>
        ))}
      </ul>
      {onNext && (
        <button className="primary" onClick={onNext}>
          {online ? 'Got it' : 'Next puzzle'}
        </button>
      )}
    </section>
  );
}

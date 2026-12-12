import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle, useNewMatch, TurnTag, turnLabel } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { RIDDLES } from './riddles';
import { LINE_MULT, atOf, baseOf, canMove, isSphinx, isSudden, riddleOf, riddleRules, type RiddleLevel, type RiddleResult } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'miss' ? 'timeout' : e.kind === 'line' ? 'move' : e.kind === 'solved' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

export function RiddleScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  riddles,
  level,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  riddles: number;
  level: RiddleLevel;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<RiddleResult | null>(null);
  const [text, setText] = useState('');
  const config = useMemo(() => ({ seats, options: { riddles, level }, timerOn, turnSeconds, soundFor }), [seats, riddles, level, timerOn, turnSeconds]);
  const game = useGame(riddleRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  const lastKey = s.last ? `${s.last.riddle}:${s.idx}:${s.result.kind}` : null;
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
    const t = setTimeout(() => setShown(null), 4000);
    return () => clearTimeout(t);
  }, [online, shown, over]);

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const actor: Seat | null = online ? (canMove(s, online.mySeat) ? online.mySeat : null) : game.isHumanTurn && game.seat !== null ? game.seat : null;
  useEffect(() => setText(''), [s.idx, actor]);
  const r = riddleOf(s);
  const base = baseOf(s);
  const shared = !online && humans.length > 1;
  const status = (i: number) => (!s.inPlay.includes(i) ? 'sits out' : s.out.includes(i) ? 'out ✗' : s.passed.includes(i) ? 'wants a clue' : 'thinking…');
  const me = online?.mySeat;

  const line = over
    ? 'Game over'
    : shown
      ? shown.winner === null
        ? 'Nobody got it'
        : `${names[shown.winner]} got it!`
      : actor !== null
        ? `${shared ? `${names[actor]}: ` : ''}answer now for ×${LINE_MULT[s.line]}, or ask for the next line`
        : me !== undefined && s.out.includes(me)
          ? 'Wrong answer. You sit out this riddle.'
          : me !== undefined && s.passed.includes(me)
            ? 'Waiting for the others before the next line…'
            : 'Thinking…';

  const submit = () => {
    if (actor === null || !text.trim()) return;
    game.humanMove(actor, { kind: 'answer', text, at: atOf(s) });
    setText('');
  };

  const movers = profiles.flatMap((_, i) => (canMove(s, i) ? [i] : []));
  const soleMover = movers.length === 1 ? movers[0] : null;

  return (
    <main className="play theme-riddles">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Riddle Me This</h1>
      </div>
      {/* A gold turn label only when exactly one player may act (not while everyone answers at once). */}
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
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.scores[i]}`).join(' · ')}</p>
      </ResultPanel>

      {shown ? (
        <SolvedCard r={shown} names={names} onNext={over ? undefined : () => setShown(null)} online={!!online} />
      ) : (
        !over && (
          <>
            <section className="ff-card rm-card">
              <p className="ff-kicker">
                {isSudden(s) ? 'Sudden death' : isSphinx(s) ? 'The Sphinx riddle · double' : `Riddle ${s.idx + 1} of ${s.total}`} · {r.cat} · {base}
              </p>
              <div className="rm-lines" aria-live="polite">
                {r.lines.map((l, i) =>
                  i <= s.line ? (
                    <p key={i} className="rm-line">
                      {l}
                    </p>
                  ) : (
                    <p key={i} className="rm-line hidden" aria-hidden="true">
                      Line {i + 1}
                    </p>
                  ),
                )}
              </div>
              <p className="ff-stakes">
                Right now: +{base * LINE_MULT[s.line]!} · wrong: −{base / 2}, and you sit out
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
            {actor !== null && (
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
                  <button type="button" className="rm-pass" onClick={() => game.humanMove(actor, { kind: 'pass', at: atOf(s) })}>
                    {s.line < 2 ? 'Next line' : 'Give up'}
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

function SolvedCard({ r, names, onNext, online }: { r: RiddleResult; names: string[]; onNext?: () => void; online: boolean }) {
  const riddle = RIDDLES[r.riddle]!;
  return (
    <section className="ff-card rm-card reveal" aria-live="polite">
      <p className="ff-kicker">
        {r.sudden ? 'Sudden death' : r.sphinx ? 'The Sphinx riddle' : 'The answer'} · {riddle.cat}
      </p>
      <div className="rm-lines">
        {riddle.lines.map((l, i) => (
          <p key={i} className="rm-line">
            {l}
          </p>
        ))}
      </div>
      <p className="rm-stamp">{riddle.a}</p>
      <ul className="ff-results">
        {r.winner !== null && (
          <li className="ok">
            {names[r.winner]} on line {r.line + 1} +{r.gain}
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
          {online ? 'Got it' : 'Next riddle'}
        </button>
      )}
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle, useNewMatch } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { LINE, PUZZLES, atOf, canMove, puzzleOf, tugRules, typeTitle, type TugKinds, type TugLevel, type TugResult } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'miss' ? 'timeout' : e.kind === 'pull' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

const ASK: Record<string, string> = {
  photo: 'Name the photo',
  rebus: 'Solve the rebus',
  spell: 'Fix the spelling',
  emoji: 'Name the movie, show, game or saying',
  scramble: 'Unscramble it',
  vowels: 'Put the vowels back',
  pattern: 'What comes next?',
};

export function TugScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  limit,
  level,
  kinds,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  limit: number;
  level: TugLevel;
  kinds: TugKinds;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<TugResult | null>(null);
  const [text, setText] = useState('');
  const config = useMemo(() => ({ seats, options: { limit, level, kinds }, timerOn, turnSeconds, soundFor }), [seats, limit, level, kinds, timerOn, turnSeconds]);
  const game = useGame(tugRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  const lastKey = s.last ? `${s.idx}:${s.last.puzzle}:${s.result.kind}` : null;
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
    if (!shown || over) return;
    const t = setTimeout(() => setShown(null), online ? 2500 : 1800);
    return () => clearTimeout(t);
  }, [online, shown, over]);

  useEffect(() => {
    const next = PUZZLES[s.deck[s.idx + 1] ?? -1];
    if (next?.img) new Image().src = next.img;
  }, [s.deck, s.idx]);

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const actor: Seat | null = online ? (canMove(s, online.mySeat) ? online.mySeat : null) : game.isHumanTurn && game.seat !== null ? game.seat : null;
  useEffect(() => setText(''), [s.idx, actor]);
  const p = puzzleOf(s);
  const shared = !online && humans.length > 1;
  const me = online?.mySeat;
  // Knot: 0% is seat 0's line (left), 100% seat 1's line (right).
  const knotPct = 50 + (s.knot / LINE) * 50;
  const sudden = s.idx >= s.limit;

  const line = over
    ? 'Game over'
    : shown
      ? shown.winner === null
        ? `Nobody pulled · ${PUZZLES[shown.puzzle]!.a}`
        : `${names[shown.winner]} pulls! · ${PUZZLES[shown.puzzle]!.a}`
      : actor !== null
        ? `${shared ? `${names[actor]}: ` : ''}type it fast, or skip`
        : me !== undefined && s.out.includes(me)
          ? 'Wrong answer. Wait for the next puzzle.'
          : 'Waiting…';

  const submit = () => {
    if (actor === null || !text.trim()) return;
    game.humanMove(actor, { kind: 'answer', text, at: atOf(s) });
    setText('');
  };

  return (
    <main className="play theme-tug">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Tug of War</h1>
      </div>
      <div className="tg-rope" aria-label={`Knot ${s.knot === 0 ? 'in the middle' : `${Math.abs(s.knot)} steps toward ${names[s.knot < 0 ? 0 : 1]}`}`}>
        {profiles.map((pr, i) => (
          <span key={i} className={`tg-end tg-end-${i}`} style={seatStyle(pr)}>
            <span className="seat-badge small">
              <Icon id={pr.icon} size={18} />
            </span>
            <span className="chip-name">{pr.name}</span>
            <span className="chip-sub">{s.pulls[i]} pulls</span>
          </span>
        ))}
        <div className="tg-track">
          <span className="tg-mid" />
          <span className="tg-knot" style={{ left: `${knotPct}%` }} />
        </div>
      </div>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {line}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart ? () => { newMatch(); game.restart?.(); } : undefined} onExit={onExit}>
        <p className="result-sub">{profiles.map((pr, i) => `${pr.name} ${s.pulls[i]} pulls`).join(' · ')}</p>
      </ResultPanel>
      {!over && !shown && (
        <>
          <section className="ff-card tg-card">
            <p className="ff-kicker">
              {sudden ? 'Sudden death' : `Puzzle ${s.idx + 1} of ${s.limit}`} · {typeTitle(p.t)}
              {p.cat ? ` · ${p.cat}` : ''}
            </p>
            <p className="cc-ask">{ASK[p.t] ?? 'Solve it'}</p>
            {p.img ? <img className="cc-pic" src={p.img} alt="Puzzle picture" key={atOf(s)} /> : <p className="tg-show" key={atOf(s)}>{p.show}</p>}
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
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Your answer" aria-label="Your answer" maxLength={60} autoComplete="off" autoCapitalize="off" spellCheck={false} />
              <div className="rm-buttons">
                <button type="submit" className="primary" disabled={!text.trim()}>
                  Answer
                </button>
                <button type="button" className="rm-pass" onClick={() => game.humanMove(actor, { kind: 'pass', at: atOf(s) })}>
                  Skip
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </main>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { ERA_NAMES, SURVEYS } from './surveys';
import { MAX_GUESS, atOf, findAnswer, boardSize, canMove, feudRules, multOf, strikeLimit, surveyOf, type EraOption, type FeudLevel, type FeudRound } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'hit' ? 'capture' : e.kind === 'strike' ? 'timeout' : e.kind === 'locked' ? 'move' : e.kind === 'win' ? 'win' : null;
}

function Board({ survey, size, found, profiles, all }: { survey: number; size: number; found: (Seat | null)[]; profiles: PlayerProfile[]; all?: boolean }) {
  const ans = SURVEYS[survey]!.ans.slice(0, size);
  return (
    <ol className="ef-board">
      {ans.map((a, i) => {
        const who = found[i];
        const open = who !== null && who !== undefined;
        return (
          <li key={i} className={`ef-slot ${open ? 'open' : all ? 'missed' : ''}`} style={open ? seatStyle(profiles[who]!) : undefined}>
            <span className="ef-rank">{i + 1}</span>
            {open || all ? (
              <>
                <span className="ef-text">{a.t}</span>
                <span className="ef-pts">{a.p}</span>
              </>
            ) : (
              <span className="ef-text ef-hidden">?</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function FeudScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  rounds,
  era,
  level,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  rounds: number;
  era: EraOption;
  level: FeudLevel;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<FeudRound | null>(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const config = useMemo(() => ({ seats, options: { rounds, era, level }, timerOn, turnSeconds, soundFor }), [seats, rounds, era, level, timerOn, turnSeconds]);
  const game = useGame(feudRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  const lastKey = s.last ? `${s.last.survey}:${s.idx}:${s.result.kind}` : null;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (s.last && lastKey !== seen.current) {
      seen.current = lastKey;
      setShown(s.last);
    }
  }, [s.last, lastKey]);
  useEffect(() => {
    if (!online || !shown || over) return;
    const t = setTimeout(() => setShown(null), 6000);
    return () => clearTimeout(t);
  }, [online, shown, over]);

  const humans = seats.flatMap((c, i) => (c.kind === 'human' ? [i] : []));
  const actor: Seat | null = online ? (canMove(s, online.mySeat) ? online.mySeat : null) : game.isHumanTurn && game.seat !== null ? game.seat : null;
  const at = atOf(s);
  useEffect(() => {
    setText('');
    setNote(null);
  }, [at, actor]);
  const err = note ?? ('error' in game ? (game.error as string | null) : null);
  const shared = !online && humans.length > 1;
  const secret = s.phase !== 'play';
  const sv = surveyOf(s);
  const mult = multOf(s);
  const ctrl = s.controller;
  const status = (i: number) =>
    s.phase === 'play' ? (i === ctrl ? 'in control' : '') : s.phase === 'steal' && i === ctrl ? 'waiting' : s.order.includes(i) ? 'locked in 🔒' : 'thinking…';

  const line = over
    ? 'Game over'
    : shown
      ? 'Survey says…'
      : actor !== null
        ? s.phase === 'faceoff'
          ? `${names[actor]}, face-off! Name the top answer.${shared ? ' (Everyone else, look away!)' : ''}`
          : s.phase === 'play'
            ? `${names[actor]}, name another answer.`
            : `${names[actor]}, steal it! One answer for the whole bank.${shared ? ' (Everyone else, look away!)' : ''}`
        : s.phase === 'play' && ctrl !== null
          ? `${names[ctrl]} has control.`
          : online && s.order.includes(online.mySeat)
            ? 'Locked in. Waiting for the others…'
            : s.phase === 'steal'
              ? 'The others are trying to steal…'
              : 'Waiting for the face-off…';

  return (
    <main className="play theme-feud">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Era Feud</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((pr, i) => (
          <li key={i} className={`dm-seat ${canMove(s, i) && !over ? 'active' : ''}`} style={seatStyle(pr)}>
            <span className="seat-badge small">
              <Icon id={pr.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">{pr.name}</span>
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
        <RoundCard r={shown} names={names} profiles={profiles} onNext={over ? undefined : () => setShown(null)} online={!!online} />
      ) : (
        !over && (
          <>
            <section className="ff-card ef-card">
              <p className="ff-kicker">
                Round {s.idx + 1} of {s.total} · {ERA_NAMES[sv.era]}
                {mult > 1 ? ` · ×${mult} points!` : ''}
              </p>
              <p className="ff-claim">{sv.q}</p>
              <div className="ef-status">
                <span className="ef-bank">Bank {s.bank}</span>
                <span className="ef-strikes" aria-label={`${s.strikes} of ${strikeLimit(s)} strikes`}>
                  {Array.from({ length: strikeLimit(s) }, (_, i) => (
                    <b key={i} className={i < s.strikes ? 'on' : ''}>
                      ✕
                    </b>
                  ))}
                </span>
              </div>
            </section>
            <Board survey={s.deck[s.idx]!} size={boardSize(s)} found={s.found} profiles={profiles} />
            {s.misses.length > 0 && <p className="ef-misses">✕ {s.misses.join(' · ')}</p>}
            {actor !== null && (
              <form
                className="rm-answer"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!text.trim()) return;
                  // Naming an answer that is already up is not a strike: say so and let them try again.
                  if (s.phase === 'play' && findAnswer(s, text) < 0 && findAnswer(s, text, true) >= 0) {
                    setNote('That one’s already on the board.');
                    setText('');
                    return;
                  }
                  game.humanMove(actor, { kind: 'guess', text, at });
                }}
              >
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={secret ? 'Your secret answer' : 'Your answer'}
                  aria-label="Your answer"
                  maxLength={MAX_GUESS}
                  autoComplete="off"
                />
                <div className="rm-buttons">
                  <button type="submit" className="primary" disabled={!text.trim()}>
                    {secret ? 'Lock in' : 'Answer'}
                  </button>
                </div>
              </form>
            )}
            {err && <p className="ef-error">{err}</p>}
          </>
        )
      )}
    </main>
  );
}

function RoundCard({ r, names, profiles, onNext, online }: { r: FeudRound; names: string[]; profiles: PlayerProfile[]; onNext?: () => void; online: boolean }) {
  const sv = SURVEYS[r.survey]!;
  const headline =
    r.winner === null || r.bank === 0
      ? 'Nobody banked this one'
      : r.how === 'steal'
        ? `${names[r.winner]} steals ${r.bank}!`
        : r.how === 'clear'
          ? `${names[r.winner]} cleared the board: +${r.bank}`
          : `${names[r.winner]} holds on: +${r.bank}`;
  return (
    <section className="ff-card ef-card reveal" aria-live="polite">
      <p className="ff-kicker">
        Survey says · {ERA_NAMES[sv.era]}
        {r.mult > 1 ? ` · ×${r.mult}` : ''}
      </p>
      <p className="ff-claim">{sv.q}</p>
      <p className="ef-headline">{headline}</p>
      <Board survey={r.survey} size={r.found.length} found={r.found} profiles={profiles} all />
      <p className="ef-note">Survey points are estimates of how 100 people of that generation would answer, not a real poll.</p>
      {onNext && (
        <button className="primary" onClick={onNext}>
          {online ? 'Got it' : 'Next round'}
        </button>
      )}
    </section>
  );
}

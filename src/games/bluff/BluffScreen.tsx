import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { PROMPTS } from './prompts';
import { HOUSE, MAX_FAKE, TRUTH, atOf, bluffRules, canMove, isDouble, ownChoice, promptOf, valueOf, type BluffLevel, type BluffReveal } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  return e.kind === 'locked' ? 'move' : e.kind === 'reveal' ? 'capture' : e.kind === 'win' ? 'win' : null;
}

/** The fact with its blank shown as a line, or filled in. */
function Fact({ q, fill }: { q: string; fill?: string }) {
  const [a, b] = q.split('___');
  return (
    <p className="ff-claim">
      {a}
      {fill ? <strong className="bm-fill">{fill}</strong> : <span className="bm-blank">_____</span>}
      {b}
    </p>
  );
}

export function BluffScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  rounds,
  level,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  rounds: number;
  level: BluffLevel;
}) {
  const names = profiles.map((p) => p.name);
  const [shown, setShown] = useState<BluffReveal | null>(null);
  const [text, setText] = useState('');
  const config = useMemo(() => ({ seats, options: { rounds, level }, timerOn, turnSeconds, soundFor }), [seats, rounds, level, timerOn, turnSeconds]);
  const game = useGame(bluffRules, config, !online && shown !== null, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';

  const lastKey = s.last ? `${s.last.prompt}:${s.idx}:${s.result.kind}` : null;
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
  useEffect(() => setText(''), [s.idx, s.phase, actor]);
  const shared = !online && humans.length > 1;
  const p = promptOf(s);
  const v = valueOf(s);
  const status = (i: number) => (s.phase === 'vote' && s.knew[i] ? 'knew it! 🎯' : s.order.includes(i) ? 'locked in 🔒' : s.phase === 'write' ? 'writing…' : 'voting…');
  const own = actor !== null ? ownChoice(s, actor) : -1;
  const at = atOf(s);

  const line = over
    ? 'Game over'
    : shown
      ? 'The truth comes out'
      : actor !== null
        ? s.phase === 'write'
          ? `${names[actor]}, write a fake answer that sounds real.${shared ? ' (Everyone else, look away!)' : ''}`
          : `${names[actor]}, which one is true?${shared ? ' (Everyone else, look away!)' : ''}`
        : online && s.order.includes(online.mySeat)
          ? 'Locked in. Waiting for the others…'
          : online && s.knew[online.mySeat]
            ? 'You wrote the real answer! Sit back while the others vote.'
            : 'Waiting for the others…';

  return (
    <main className="play theme-bluff">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Bluff Master</h1>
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
                {over || shown ? '' : ` · ${status(i)}`}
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
        <RevealCard r={shown} names={names} onNext={over ? undefined : () => setShown(null)} online={!!online} />
      ) : (
        !over && (
          <>
            <section className="ff-card bm-card">
              <p className="ff-kicker">
                Fact {s.idx + 1} of {s.total} · {p.cat} · {v}
                {isDouble(s) ? ' · last one, double!' : ''}
              </p>
              <Fact q={p.q} />
              <p className="ff-stakes">
                {s.phase === 'write' ? `Fool someone: +${v / 2} each · write the truth: +${v}` : `Pick the truth: +${v} · fall for the house: −${v / 2}`}
              </p>
            </section>
            {actor !== null && s.phase === 'write' && (
              <form
                className="rm-answer"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (text.trim()) game.humanMove(actor, { kind: 'fake', text, at });
                }}
              >
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Your fake answer" aria-label="Your fake answer" maxLength={MAX_FAKE} autoComplete="off" />
                <div className="rm-buttons">
                  <button type="submit" className="primary" disabled={!text.trim()}>
                    Lock in my fake
                  </button>
                </div>
              </form>
            )}
            {actor !== null && s.phase === 'vote' && (
              <div className="bm-choices">
                {s.choices.map((c, i) =>
                  i === own ? (
                    <button key={i} className="bm-choice mine" disabled>
                      {c} <small>(yours)</small>
                    </button>
                  ) : (
                    <button key={i} className="bm-choice" onClick={() => game.humanMove(actor, { kind: 'vote', pick: i, at })}>
                      {c}
                    </button>
                  ),
                )}
              </div>
            )}
          </>
        )
      )}
    </main>
  );
}

function RevealCard({ r, names, onNext, online }: { r: BluffReveal; names: string[]; onNext?: () => void; online: boolean }) {
  const p = PROMPTS[r.prompt]!;
  const who = (owners: number[]) =>
    owners.map((o) => (o === TRUTH ? 'the truth' : o === HOUSE ? 'house fake' : `${names[o]}’s fake`)).join(' · ');
  return (
    <section className="ff-card bm-card reveal" aria-live="polite">
      <p className="ff-kicker">
        {r.double ? 'Last one, double' : 'The truth'} · {p.cat}
      </p>
      <Fact q={p.q} fill={p.a} />
      <ul className="bm-reveal">
        {r.choices.map((c, i) => {
          const fooled = r.votes.flatMap((v, seat) => (v === i ? [names[seat]] : []));
          const truth = r.owners[i]!.includes(TRUTH);
          return (
            <li key={i} className={truth ? 'ok' : ''}>
              <strong>{c}</strong>
              <small>
                {who(r.owners[i]!)}
                {fooled.length ? ` · picked by ${fooled.join(', ')}` : ''}
              </small>
            </li>
          );
        })}
      </ul>
      <ul className="ff-results">
        {r.gains.map((g, i) => (
          <li key={i} className={g > 0 ? 'ok' : g < 0 ? 'no' : ''}>
            {names[i]} {r.knew[i] ? 'wrote the truth 🎯 ' : ''}
            {g > 0 ? `+${g}` : g < 0 ? `−${-g}` : '+0'}
          </li>
        ))}
      </ul>
      {onNext && (
        <button className="primary" onClick={onNext}>
          {online ? 'Got it' : 'Next fact'}
        </button>
      )}
    </section>
  );
}

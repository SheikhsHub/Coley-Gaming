import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { SketchCanvas, Tools } from './Canvas';
import { DRAWER_POINTS, ROUND_MS, type Stroke } from './rules';
import { MAX_GUESS, fromStroke, sketchRoomOptions, sketchRoomRules, toStroke, type RoomStroke, type SketchRoomMove, type SketchRoomState } from './room';

function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'correct':
      return 'capture';
    case 'start':
    case 'round':
      return 'move';
    case 'roundEnd':
      return 'timeout';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

/** Sketch It in a remote room: the drawer draws on their phone, everyone else guesses on theirs. */
export function SketchRoomScreen({
  profiles,
  seats,
  timerOn,
  variant,
  online,
  onExit,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  variant: string | undefined;
  online: OnlineHandle;
  onExit: () => void;
}) {
  const config = useMemo(
    () => ({ seats, options: sketchRoomOptions(variant), timerOn, turnSeconds: ROUND_MS / 1000, soundFor }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [variant, timerOn],
  );
  const game = useGame(sketchRoomRules, config, false, online);
  const s = game.session.game as SketchRoomState;
  const me = online.mySeat;
  const drawing = s.drawer === me;
  const name = (seat: number) => profiles[seat]?.name ?? `Player ${seat + 1}`;
  const send = (move: SketchRoomMove) => game.humanMove(me, move);

  const [ink, setInk] = useState('#111827');
  const [brush, setBrush] = useState(0.018);
  const [text, setText] = useState('');
  // Strokes this device drew that the server hasn't echoed back yet.
  const [pending, setPending] = useState<RoomStroke[]>([]);
  const nextId = useRef(0);
  const roundKey = `${s.round}:${s.phase}`;
  useEffect(() => setPending([]), [roundKey]);

  const serverIds = useMemo(() => new Set(s.strokes.map((x) => `${x.id}:${x.part}`)), [s.strokes]);
  const shown: Stroke[] = useMemo(() => {
    const extra = pending.filter((x) => !serverIds.has(`${x.id}:${x.part}`));
    return [...s.strokes, ...extra].map(toStroke);
  }, [s.strokes, pending, serverIds]);

  const onStroke = (st: Stroke) => {
    const top = Math.max(nextId.current, ...s.strokes.map((x) => x.id + 1), ...pending.map((x) => x.id + 1));
    nextId.current = top + 1;
    const parts = fromStroke(st, top);
    setPending((p) => [...p, ...parts]);
    for (const part of parts) send({ type: 'stroke', s: part });
  };

  const iGotIt = s.correct.some((c) => c.seat === me);
  const badges = Object.fromEntries(s.scores.map((v, i) => [i, `${v} pts${i === s.drawer && s.phase !== 'over' ? ' · drawing' : ''}`]));
  const guess = () => {
    const t = text.trim().slice(0, MAX_GUESS);
    if (!t) return;
    send({ type: 'guess', text: t });
    setText('');
  };

  return (
    <main className="play theme-sketch">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>
          Sketch It · Round {Math.min(s.round, s.totalRounds)} of {s.totalRounds}
        </h1>
      </div>
      <PlayerBar profiles={profiles} seats={seats} active={s.phase === 'over' ? null : s.drawer} badges={badges} activeLabel={(i) => (i === me ? 'You’re drawing' : 'Drawing')} />

      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{s.scores.map((v, i) => `${name(i)} ${v}`).join(' · ')}</p>
        {!game.restart && <p className="result-sub">The host can start another game.</p>}
      </ResultPanel>

      {s.phase === 'reveal' &&
        (drawing ? (
          <section className="sk-card">
            <p className="sk-label">Your word — only you can see it</p>
            <p className="sk-word">{s.word}</p>
            <p>Draw it — no letters or numbers. Everyone else types guesses on their own phone.</p>
            <div className="actions">
              <button className="primary" onClick={() => send({ type: 'start' })}>
                Start drawing{timerOn ? ' (60 seconds)' : ''}
              </button>
              {!s.skipped && (
                <button className="secondary" onClick={() => send({ type: 'skip' })}>
                  Skip this word (once)
                </button>
              )}
            </div>
          </section>
        ) : (
          <section className="sk-card">
            <h2>{name(s.drawer)} is getting a word</h2>
            <p>Get ready to guess. The drawing appears here as they draw.</p>
          </section>
        ))}

      {s.phase === 'drawing' && (
        <>
          <TurnTimer remaining={game.remaining} total={ROUND_MS} />
          {drawing ? (
            <p className="sk-blanks">
              Draw: <b>{s.word}</b>
            </p>
          ) : (
            <>
              <div className="sk-status">
                <span>
                  <b>{name(s.drawer)}</b> is drawing
                </span>
              </div>
              <p className="sk-blanks" aria-label={`${(s.shape ?? '').replace(/[^_]/g, '').length} letters`}>
                {s.shape}
              </p>
            </>
          )}
          <SketchCanvas strokes={shown} onStroke={drawing ? onStroke : undefined} ink={ink} brush={brush} disabled={!drawing} />
          {drawing ? (
            <>
              <Tools
                ink={ink}
                brush={brush}
                onInk={setInk}
                onBrush={setBrush}
                onUndo={() => {
                  setPending([]);
                  send({ type: 'undo' });
                }}
                onClear={() => {
                  setPending([]);
                  send({ type: 'clear' });
                }}
              />
              <div className="actions">
                <button className="secondary" onClick={() => send({ type: 'giveUp' })}>
                  {s.correct.length ? 'End round' : 'Nobody got it — end round'}
                </button>
              </div>
            </>
          ) : iGotIt ? (
            <p className="sk-got">You got it! Wait for the others.</p>
          ) : (
            <form
              className="sk-guess"
              onSubmit={(e) => {
                e.preventDefault();
                guess();
              }}
            >
              <input aria-label="Your guess" placeholder="Type your guess…" maxLength={MAX_GUESS} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
              <button className="primary" type="submit" disabled={!text.trim()}>
                Guess
              </button>
            </form>
          )}
          {s.feed.length > 0 && (
            <ul className="sk-feed" aria-live="polite">
              {s.feed
                .slice(-6)
                .reverse()
                .map((f, i) => (
                  <li key={s.feed.length - i} className={f.kind}>
                    <b>{f.seat === me ? 'You' : name(f.seat)}</b>{' '}
                    {f.kind === 'correct' ? 'got it!' : f.kind === 'close' ? 'is close!' : `guessed “${f.text}”`}
                  </li>
                ))}
            </ul>
          )}
        </>
      )}

      {s.phase === 'roundEnd' && (
        <section className="sk-card">
          <p className="sk-label">{s.ended === 'time' ? "Time's up! The word was" : 'The word was'}</p>
          <p className="sk-word">{s.word}</p>
          <SketchCanvas strokes={shown} disabled />
          <ul className="sk-round">
            {s.correct.length === 0 && <li>Nobody got it this time.</li>}
            {s.correct.map((c, n) => (
              <li key={c.seat}>
                {n + 1}. {name(c.seat)} +{c.points}
              </li>
            ))}
            {s.correct.length > 0 && (
              <li>
                {name(s.drawer)} (drawer) +{s.correct.length * DRAWER_POINTS}
              </li>
            )}
          </ul>
          {drawing ? (
            <button className="primary" onClick={() => send({ type: 'next' })}>
              {s.round >= s.totalRounds ? 'See final scores' : `Next: ${name((s.drawer + 1) % s.players)} draws`}
            </button>
          ) : (
            <p>Waiting for {name(s.drawer)} to start the next round…</p>
          )}
        </section>
      )}

      {s.phase === 'over' && <SketchCanvas strokes={shown} disabled />}
    </main>
  );
}

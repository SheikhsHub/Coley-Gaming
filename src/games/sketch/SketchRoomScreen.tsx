import { rememberSketchWords } from './recent';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameEvent, Seat } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { PlayerBar, ResultPanel } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { SketchCanvas, Tools, type ShapeId } from './Canvas';
import { COUNTDOWN_MS, ROUND_MS, drawerEarned, type Stroke } from './rules';
import { PLAYER_COLOURS } from '../../ui/players';
import { Countdown, LastTen, PassScreen, RoundBurst, buzz } from './RoundFx';
import { MAX_GUESS, fromStroke, sketchRoomOptions, sketchRoomRules, toStroke, type RoomStroke, type SketchRoomMove, type SketchRoomState } from './room';
import { sketchThemeLabel } from './words';

const clock = (ms: number) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

function soundFor(e: GameEvent, seat: Seat): SoundName | null {
  switch (e.kind) {
    case 'correct':
      return null; // the round-end burst plays the chime
    case 'close':
    case 'wrong':
      return e.seat === seat ? e.kind : null;
    case 'start':
    case 'round':
      return 'move';
    case 'roundEnd':
      return null; // the round-end burst plays the chime or the time-up tone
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
  rounds,
  online,
  onExit,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  variant: string | undefined;
  rounds?: string;
  online: OnlineHandle;
  onExit: () => void;
}) {
  const config = useMemo(
    () => ({ seats, options: sketchRoomOptions(variant, undefined, rounds), timerOn, turnSeconds: (ROUND_MS + COUNTDOWN_MS) / 1000, soundFor: (e: GameEvent) => soundFor(e, online.mySeat) }),
    [seats, variant, rounds, timerOn, online.mySeat],
  );
  const theme = sketchThemeLabel(variant);
  const game = useGame(sketchRoomRules, config, false, online);
  const s = game.session.game as SketchRoomState;
  const me = online.mySeat;
  const drawing = s.drawer === me;
  const name = (seat: number) => profiles[seat]?.name ?? `Player ${seat + 1}`;
  const send = (move: SketchRoomMove) => game.humanMove(me, move);

  const [ink, setInk] = useState('#111827');
  const [brush, setBrush] = useState(0.018);
  const [shape, setShape] = useState<ShapeId>('free');
  const [text, setText] = useState('');
  // Hiding the prompt only covers it on this phone; guessers never receive the word.
  const [hidePrompt, setHidePrompt] = useState(false);
  // Strokes this device drew that the server hasn't echoed back yet.
  const [pending, setPending] = useState<RoomStroke[]>([]);
  const nextId = useRef(0);
  const roundKey = `${s.round}:${s.phase}`;
  useEffect(() => setPending([]), [roundKey]);
  // Every phone remembers the words it saw, so its next game or room reaches for other words first.
  useEffect(() => {
    if (s.phase === 'roundEnd' && s.word) rememberSketchWords([s.word]);
  }, [s.phase, s.word]);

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
  // The room clock includes the 3-2-1; the drawing clock is what's left after it.
  // Once strokes appear, never keep a guesser stuck in countdown due to clock drift.
  const counting = s.phase === 'drawing' && s.strokes.length === 0 && game.remaining !== null && game.remaining > ROUND_MS;
  const drawLeft = game.remaining === null ? null : Math.min(ROUND_MS, game.remaining);
  // Keyboard open: shrink the drawing into the space above it so guessers can see and type at once.
  const [typing, setTyping] = useState(false);
  const dock = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (s.phase !== 'drawing' || drawing || iGotIt) setTyping(false);
  }, [s.phase, drawing, iGotIt]);
  useEffect(() => {
    const vv = window.visualViewport;
    const el = dock.current;
    if (!typing || !vv || !el) return;
    const fit = () => {
      el.style.setProperty('--vv-top', `${Math.max(0, vv.offsetTop)}px`);
      el.style.setProperty('--vv-h', `${Math.max(220, vv.height)}px`);
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
      el.style.removeProperty('--vv-top');
      el.style.removeProperty('--vv-h');
    };
  }, [typing]);
  // The new drawer's phone buzzes and shows their turn.
  const [seenTurn, setSeenTurn] = useState('');
  const turnId = `${s.round}`;
  useEffect(() => {
    if (s.phase === 'reveal' && drawing) buzz([80, 60, 80]);
  }, [s.phase, drawing, turnId]);
  const latestFeed = s.feed.length > 0 ? s.feed[s.feed.length - 1]! : null;
  const badges = Object.fromEntries(s.scores.map((v, i) => [i, `${v} pts${i === s.drawer && s.phase !== 'over' ? ' · drawing' : ''}`]));
  const guess = () => {
    if (counting) return;
    const t = text.trim().slice(0, MAX_GUESS);
    if (!t) return;
    send({ type: 'guess', text: t });
    setText('');
    inputRef.current?.focus();
  };

  return (
    <main className="play theme-sketch sk-page">
      <div className="play-bar sk-bar">
        <button className="sk-back" onClick={onExit} aria-label="Back to games">
          ‹
        </button>
        <h1 className="sk-title">
          {s.targetScore
            ? `Sketch It · Point Race (First to ${s.targetScore})`
            : `Sketch It · Round ${Math.min(s.round, s.totalRounds)} of ${s.totalRounds}`}
        </h1>
      </div>
      {s.phase === 'drawing' ? (
        <details className="sk-panel sk-scores">
          <summary>
            Scores <span>{s.scores.map((v, i) => `${name(i)} ${v}`).join(' · ')}</span>
          </summary>
          <PlayerBar profiles={profiles} seats={seats} active={s.drawer} badges={badges} activeLabel={(i) => (i === me ? 'You’re drawing' : 'Drawing')} />
        </details>
      ) : (
        <PlayerBar profiles={profiles} seats={seats} active={s.phase === 'over' ? null : s.drawer} badges={badges} activeLabel={(i) => (i === me ? 'You’re drawing' : 'Drawing')} />
      )}

      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{s.scores.map((v, i) => `${name(i)} ${v}`).join(' · ')}</p>
        {!game.restart && <p className="result-sub">The host can start another game.</p>}
      </ResultPanel>

      {s.phase === 'reveal' &&
        (drawing ? (
          seenTurn !== turnId ? (
            <PassScreen profile={profiles[me]!} title="Your turn to draw," note="Keep your word hidden." button="Show my word" onReady={() => setSeenTurn(turnId)} />
          ) : (
            <section className="sk-card">
              <div className="sk-theme-pill">Theme · <b>{theme}</b></div>
              <p className="sk-label">Your word — only you can see it</p>
              <p className="sk-word">{s.word}</p>
              <p>Draw it — no letters or numbers. Everyone else types guesses on their own phone.</p>
              <div className="actions">
                <button className="primary" onClick={() => send({ type: 'start' })}>
                  Ready — start the countdown
                </button>
                {!s.skipped && s.skipAvailable !== false && (
                  <button className="secondary" onClick={() => send({ type: 'skip' })}>
                    Skip this word (−5 pts)
                  </button>
                )}
              </div>
            </section>
          )
        ) : (
          <section className="sk-card">
            <div className="sk-theme-pill">Theme · <b>{theme}</b></div>
            <h2>{name(s.drawer)} is getting a word</h2>
            <p>Get ready to guess. The drawing appears here as they draw.</p>
          </section>
        ))}

      {s.phase === 'drawing' && (
        <>
          <div className="sk-statusrow">
            <span className={`sk-turnpill ${drawing ? 'me' : ''}`}>
              <i aria-hidden /> {drawing ? '✎ Your turn · Draw' : `${name(s.drawer)} is drawing`}
            </span>
            {drawLeft !== null && (
              <span className={`sk-clock ${!counting && drawLeft <= 10000 ? 'low' : ''}`} role="timer" aria-label={`${Math.ceil(drawLeft / 1000)} seconds left`}>
                ◷ {clock(drawLeft)}
              </span>
            )}
            {drawLeft !== null && !counting && <LastTen msLeft={drawLeft} />}
          </div>
          <div className="sk-theme-bar" aria-label={`Theme: ${theme}`}>
            <span>Theme</span>
            <strong>{theme}</strong>
          </div>
          {drawing ? (
            <section className={`sk-prompt ${hidePrompt ? 'is-hidden' : ''}`} aria-label="Your word">
              <div className="sk-prompt-inline">
                <span className="sk-label">{hidePrompt ? 'Hidden' : 'Prompt'}</span>
                <span className={`sk-promptword ${hidePrompt ? 'hidden' : ''}`}>{hidePrompt ? '••••••' : s.word}</span>
              </div>
              <button className="sk-hide" aria-pressed={hidePrompt} onClick={() => setHidePrompt(!hidePrompt)}>
                {hidePrompt ? 'Show' : 'Hide'}
              </button>
            </section>
          ) : (
            <p className="sk-blanks sk-prompt guess" aria-label={`${(s.shape ?? '').replace(/[^_]/g, '').length} letters`}>
              {s.shape}
            </p>
          )}
          <div ref={dock} className={`sk-dock ${typing && !drawing ? 'typing' : ''}`}>
          {typing && !drawing && (
            <div className="sk-dock-top">
              <span className="sk-dock-theme">{theme}</span>
              <span className="sk-blanks">{s.shape}</span>
              <div className="sk-dock-right">
                {drawLeft !== null && <span className={`sk-clock ${drawLeft <= 10000 ? 'low' : ''}`}>◷ {clock(drawLeft)}</span>}
                <button
                  type="button"
                  className="sk-dock-done"
                  onClick={() => {
                    inputRef.current?.blur();
                    setTyping(false);
                  }}
                >
                  Done
                </button>
              </div>
            </div>
          )}
          <div className={`sk-canvaswrap ${!drawing ? 'guesser' : ''}`}>
            <span className="sk-canvaspill">
              {s.targetScore ? `Point Race · First to ${s.targetScore}` : `Round ${Math.min(s.round, s.totalRounds)} / ${s.totalRounds}`}
            </span>
            <SketchCanvas strokes={shown} onStroke={drawing && !counting ? onStroke : undefined} ink={ink} brush={brush} shape={shape} disabled={!drawing || counting} />
            {counting && game.remaining !== null && <Countdown msToGo={game.remaining - ROUND_MS} />}
          </div>
          {!drawing && latestFeed && (
            <p className={`sk-instant-fb ${latestFeed.kind}`} role="status" aria-live="polite">
              <b>{latestFeed.seat === me ? 'You' : name(latestFeed.seat)}</b>{' '}
              <span>
                {latestFeed.kind === 'correct'
                  ? '✓ Guessed it!'
                  : latestFeed.kind === 'close'
                    ? 'is close!'
                    : latestFeed.text}
              </span>
            </p>
          )}
          {drawing ? (
            <Tools
              ink={ink}
              brush={brush}
              onInk={setInk}
              onBrush={setBrush} shape={shape} onShape={setShape}
              onUndo={() => {
                setPending([]);
                send({ type: 'undo' });
              }}
              onClear={() => {
                setPending([]);
                send({ type: 'clear' });
              }}
            />
          ) : iGotIt ? (
            <p className="sk-got">You got it!</p>
          ) : (
            <form
              className="sk-guess"
              onSubmit={(e) => {
                e.preventDefault();
                guess();
              }}
            >
              <input
                ref={inputRef}
                type="text"
                inputMode="text"
                enterKeyHint="send"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-label="Your guess"
                placeholder={counting ? 'Get ready to guess…' : 'Type your guess…'}
                maxLength={MAX_GUESS}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onFocus={() => setTyping(true)}
                onBlur={(e) => {
                  const next = e.relatedTarget as Node | null;
                  if (next && dock.current?.contains(next)) return;
                  setTyping(false);
                }}
                autoComplete="off"
              />
              <button className="primary" type="submit" disabled={!text.trim() || counting}>
                Guess
              </button>
            </form>
          )}
          </div>
          {s.feed.length > 0 && (
            <details className="sk-panel sk-feedpanel">
              <summary>
                Guesses · {s.feed.length}
                {latestFeed && (
                  <span className="sk-feed-preview">
                    {latestFeed.seat === me ? 'You' : name(latestFeed.seat)}:{' '}
                    {latestFeed.kind === 'correct' ? 'Guessed it!' : latestFeed.kind === 'close' ? 'Close!' : latestFeed.text}
                  </span>
                )}
              </summary>
              <ul className="sk-feed" aria-live="polite">
                {s.feed
                  .slice(-6)
                  .reverse()
                  .map((f, i) => {
                    const pts = f.kind === 'correct' ? s.correct.find((c) => c.seat === f.seat)?.points : undefined;
                    return (
                      <li key={s.feed.length - i} className={f.kind}>
                        <b>{f.seat === me ? 'You' : name(f.seat)}</b>
                        <span className="sk-feedtext">{f.kind === 'correct' ? '✓ Guessed it!' : f.kind === 'close' ? 'is close' : f.text}</span>
                        {f.kind === 'close' && <span className="sk-tag close">Close!</span>}
                        {pts !== undefined && <span className="sk-tag ok">+{pts} pts</span>}
                      </li>
                    );
                  })}
              </ul>
            </details>
          )}
          {drawing && (
            <div className="sk-foot">
              <button className="sk-done" onClick={() => send({ type: 'giveUp' })}>
                {s.correct.length ? '✓ Done drawing' : 'Nobody got it — end round'}
              </button>
            </div>
          )}
        </>
      )}

      {s.phase === 'roundEnd' && (
        <RoundBurst
          roundKey={`r${s.round}`}
          guesser={s.correct[0] ? name(s.correct[0].seat) : null}
          colour={PLAYER_COLOURS.find((c) => c.id === profiles[s.correct[0]?.seat ?? 0]?.colour)?.hex ?? '#e05a47'}
          points={s.correct[0]?.points ?? 0}
          quick={!!s.correct[0]?.quick}
          drawer={name(s.drawer)}
          drawerPoints={drawerEarned(s)}
        />
      )}
      {s.phase === 'roundEnd' && (
        <section className="sk-card">
          <div className="sk-theme-pill">Theme · <b>{theme}</b></div>
          <p className="sk-label">{s.ended === 'time' ? "Time's up! The word was" : 'The word was'}</p>
          <p className="sk-word">{s.word}</p>
          <SketchCanvas strokes={shown} disabled />
          <ul className="sk-round sk-round-big">
            {s.correct.length === 0 && <li>Nobody got it this time.</li>}
            {s.correct.map((c) => (
              <li key={c.seat}>
                {name(c.seat)} got it first +{c.points}{c.quick ? ' ⚡ quick bonus' : ''}
              </li>
            ))}
            {s.correct.length > 0 && (
              <li>
                {name(s.drawer)} (drawer) +{drawerEarned(s)}
              </li>
            )}
          </ul>
          {s.feed.length > 0 && (
            <details className="sk-round-feed">
              <summary className="sk-label">Guesses</summary>
              <ul className="sk-feed">
                {s.feed
                  .slice(-8)
                  .reverse()
                  .map((f, i) => (
                    <li key={s.feed.length - i} className={f.kind}>
                      <b>{f.seat === me ? 'You' : name(f.seat)}</b>
                      <span className="sk-feedtext">{f.kind === 'correct' ? '✓ Guessed it!' : f.kind === 'close' ? 'is close' : f.text}</span>
                    </li>
                  ))}
              </ul>
            </details>
          )}
        </section>
      )}
      {s.phase === 'roundEnd' && (() => {
        // Everyone is on their own phone: one big bar on every screen moves the game to the next turn.
        // The phone's view has no deck, so only the server can say this is the last round.
        const last = s.last === true;
        const nextSeat = (s.drawer + 1) % s.players;
        const colour = PLAYER_COLOURS.find((c) => c.id === profiles[nextSeat]?.colour)?.hex ?? '#142b36';
        return (
          <div className="sk-nextbar" style={{ ['--next' as string]: last ? '#142b36' : colour }}>
            <button className="sk-nextbar-btn" onClick={() => send({ type: 'next' })}>
              {last ? 'Finish game' : 'Next round'}
            </button>
          </div>
        );
      })()}

      {s.phase === 'over' && <SketchCanvas strokes={shown} disabled />}
    </main>
  );
}

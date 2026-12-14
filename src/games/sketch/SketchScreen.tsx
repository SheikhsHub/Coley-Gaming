import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { SeatController } from '../../engine/session';
import { cryptoRng } from '../../engine/rng';
import { PlayerBar, ResultPanel } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { SketchCanvas, Tools } from './Canvas';
import { DRAWER_POINTS, ROUND_MS, canSkipWord, createGame, giveUp, issuedPrompts, markCorrect, nextRound, skipWord, startDrawing, tick, winners, type SketchState, type Stroke } from './rules';

/** "Game Boy" → "_ _ _ _   _ _ _" so guessers know the shape of the answer. */
export function blanks(word: string): string {
  return word
    .split(/\s+/)
    .map((w) => [...w].map((ch) => (/[\p{L}\p{N}]/u.test(ch) ? '_' : ch)).join(' '))
    .join('   ');
}

export function SketchScreen({
  profiles,
  seats,
  timerOn,
  words,
  promptHistory,
  onExit,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  words: string[];
  promptHistory: RefObject<string[]>;
  onExit: () => void;
}) {
  const fresh = (history: string[]) => createGame(profiles.length, words, cryptoRng(), undefined, history);
  const [s, setS] = useState<SketchState>(() => fresh(promptHistory.current));
  const [revealed, setRevealed] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [peek, setPeek] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [ink, setInk] = useState('#111827');
  const [brush, setBrush] = useState(0.018);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (s.promptHistory) promptHistory.current = s.promptHistory;
  }, [s.promptHistory, promptHistory]);

  // Round clock.
  useEffect(() => {
    if (s.phase !== 'drawing' || s.endsAt === null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setS((cur) => {
        const next = tick(cur, t);
        if (next !== cur) play('timeout', 'sketch');
        return next;
      });
    }, 200);
    return () => clearInterval(id);
  }, [s.phase, s.endsAt]);

  useEffect(() => {
    if (s.phase === 'over') play('win', 'sketch');
  }, [s.phase]);

  const drawer = profiles[s.drawer]!;
  const status = useMemo(() => (s.phase === 'over' ? { kind: 'won' as const, winners: winners(s) } : { kind: 'playing' as const }), [s]);
  const badges = Object.fromEntries(s.scores.map((v, i) => [i, `${v} pts${i === s.drawer && s.phase !== 'over' ? ' · drawing' : ''}`]));

  const begin = () => {
    setStrokes([]);
    setS((cur) => startDrawing(cur, Date.now(), timerOn ? ROUND_MS : null));
    setNow(Date.now());
    play('move', 'sketch');
  };
  const next = () => {
    setRevealed(false);
    setSkipped(false);
    setS((cur) => nextRound(cur));
  };
  const restart = () => {
    setS(fresh(issuedPrompts(s)));
    setStrokes([]);
    setRevealed(false);
    setSkipped(false);
  };

  return (
    <main className="play theme-sketch sk-page">
      <div className="play-bar sk-bar">
        <button className="sk-back" onClick={onExit} aria-label="Back to games">
          ‹
        </button>
        <h1 className="sk-title">
          Sketch It · Round {Math.min(s.round, s.totalRounds)} of {s.totalRounds}
        </h1>
      </div>
      {s.phase === 'drawing' ? (
        <details className="sk-panel sk-scores">
          <summary>
            Scores <span>{s.scores.map((v, i) => `${profiles[i]!.name} ${v}`).join(' · ')}</span>
          </summary>
          <PlayerBar profiles={profiles} seats={seats} active={s.drawer} badges={badges} activeLabel={() => 'Drawing'} />
        </details>
      ) : (
        <PlayerBar profiles={profiles} seats={seats} active={s.phase === 'over' ? null : s.drawer} badges={badges} activeLabel={() => 'Drawing'} />
      )}

      <ResultPanel status={status} profiles={profiles} onAgain={restart} onExit={onExit}>
        <p className="result-sub">{s.scores.map((v, i) => `${profiles[i]!.name} ${v}`).join(' · ')}</p>
      </ResultPanel>

      {s.phase === 'reveal' && (
        <section className="sk-card">
          {!revealed ? (
            <>
              <h2>Pass the device to {drawer.name}</h2>
              <p>Everyone else, look away. {drawer.name}, tap below to see your secret word.</p>
              <button className="primary" onClick={() => setRevealed(true)}>
                I'm {drawer.name} — show my word
              </button>
            </>
          ) : (
            <>
              <p className="sk-label">Your word</p>
              <p className="sk-word">{s.word}</p>
              <p>Draw it — no letters or numbers. Everyone else shouts guesses. Tap a name when someone gets it.</p>
              <div className="actions">
                <button className="primary" onClick={begin}>
                  Start drawing{timerOn ? ' (60 seconds)' : ''}
                </button>
                {!skipped && canSkipWord(s) && (
                  <button
                    className="secondary"
                    onClick={() => {
                      setSkipped(true);
                      setS((cur) => skipWord(cur));
                    }}
                  >
                    Skip this word (once)
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {s.phase === 'drawing' && (
        <>
          <div className="sk-statusrow">
            <span className="sk-turnpill me">
              <i aria-hidden /> ✎ {drawer.name} is drawing
            </span>
            {s.endsAt !== null && (
              <span className={`sk-clock ${Math.max(0, s.endsAt - now) <= 10000 ? 'low' : ''}`} role="timer" aria-label={`${Math.ceil(Math.max(0, s.endsAt - now) / 1000)} seconds left`}>
                ◷ {Math.floor(Math.ceil(Math.max(0, s.endsAt - now) / 1000) / 60)}:{String(Math.ceil(Math.max(0, s.endsAt - now) / 1000) % 60).padStart(2, '0')}
              </span>
            )}
          </div>
          <section className="sk-prompt" aria-label="Secret word">
            <div>
              <span className="sk-label">Prompt</span>
              <span className={`sk-promptword ${!peek ? 'hidden' : ''}`} aria-label={`${s.word.replace(/\s+/g, '').length} letters`}>
                {peek ? s.word : blanks(s.word)}
              </span>
            </div>
            <button
              className="sk-hide"
              aria-pressed={peek}
              onPointerDown={() => setPeek(true)}
              onPointerUp={() => setPeek(false)}
              onPointerLeave={() => setPeek(false)}
              onKeyDown={(e) => e.key === ' ' && setPeek(true)}
              onKeyUp={() => setPeek(false)}
            >
              Hold to peek
            </button>
          </section>
          <div className="sk-canvaswrap">
            <span className="sk-canvaspill">
              Round {Math.min(s.round, s.totalRounds)} / {s.totalRounds} · Sketch It
            </span>
            <SketchCanvas strokes={strokes} onStroke={(st) => setStrokes((ss) => [...ss, st])} ink={ink} brush={brush} />
          </div>
          <Tools ink={ink} brush={brush} onInk={setInk} onBrush={setBrush} onUndo={() => setStrokes((ss) => ss.slice(0, -1))} onClear={() => setStrokes([])} />
          <section className="sk-who">
            <h2>Got it? Tap who guessed, in order:</h2>
            <div className="sk-names">
              {profiles.map((p, i) =>
                i === s.drawer ? null : (
                  <button
                    key={i}
                    className={`chip wide sk-name ${s.correct.some((c) => c.seat === i) ? 'on' : ''}`}
                    disabled={s.correct.some((c) => c.seat === i)}
                    onClick={() => {
                      setS((cur) => markCorrect(cur, i, Date.now()));
                      play('good', 'sketch');
                    }}
                  >
                    {p.name}
                    {s.correct.find((c) => c.seat === i) ? ` +${s.correct.find((c) => c.seat === i)!.points}` : ''}
                  </button>
                ),
              )}
            </div>
          </section>
          <div className="sk-foot">
            <button className="sk-done" onClick={() => setS((cur) => giveUp(cur))}>
              {s.correct.length ? '✓ End round' : 'Nobody got it — end round'}
            </button>
          </div>
        </>
      )}

      {s.phase === 'roundEnd' && (
        <section className="sk-card">
          <p className="sk-label">{s.ended === 'time' ? "Time's up! The word was" : 'The word was'}</p>
          <p className="sk-word">{s.word}</p>
          <SketchCanvas strokes={strokes} disabled />
          <ul className="sk-round">
            {s.correct.length === 0 && <li>Nobody got it this time.</li>}
            {s.correct.map((c, n) => (
              <li key={c.seat}>
                {n + 1}. {profiles[c.seat]!.name} +{c.points}
              </li>
            ))}
            {s.correct.length > 0 && (
              <li>
                {drawer.name} (drawer) +{s.correct.length * DRAWER_POINTS}
              </li>
            )}
          </ul>
          <button className="primary" onClick={next}>
            {s.round >= s.totalRounds ? 'See final scores' : `Next: ${profiles[(s.drawer + 1) % profiles.length]!.name} draws`}
          </button>
        </section>
      )}

      {s.phase === 'over' && <SketchCanvas strokes={strokes} disabled />}
    </main>
  );
}

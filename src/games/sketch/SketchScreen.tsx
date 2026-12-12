import { useEffect, useMemo, useState } from 'react';
import type { SeatController } from '../../engine/session';
import { cryptoRng } from '../../engine/rng';
import { PlayerBar, ResultPanel, TurnTimer } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { SketchCanvas, Tools } from './Canvas';
import { DRAWER_POINTS, ROUND_MS, createGame, giveUp, markCorrect, nextRound, skipWord, startDrawing, tick, winners, type SketchState, type Stroke } from './rules';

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
  onExit,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  words: string[];
  onExit: () => void;
}) {
  const fresh = () => createGame(profiles.length, words, cryptoRng());
  const [s, setS] = useState<SketchState>(fresh);
  const [revealed, setRevealed] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [peek, setPeek] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [ink, setInk] = useState('#111827');
  const [brush, setBrush] = useState(0.018);
  const [now, setNow] = useState(() => Date.now());

  // Round clock.
  useEffect(() => {
    if (s.phase !== 'drawing' || s.endsAt === null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setS((cur) => {
        const next = tick(cur, t);
        if (next !== cur) play('timeout');
        return next;
      });
    }, 200);
    return () => clearInterval(id);
  }, [s.phase, s.endsAt]);

  useEffect(() => {
    if (s.phase === 'over') play('win');
  }, [s.phase]);

  const drawer = profiles[s.drawer]!;
  const status = useMemo(() => (s.phase === 'over' ? { kind: 'won' as const, winners: winners(s) } : { kind: 'playing' as const }), [s]);
  const badges = Object.fromEntries(s.scores.map((v, i) => [i, `${v} pts${i === s.drawer && s.phase !== 'over' ? ' · drawing' : ''}`]));

  const begin = () => {
    setStrokes([]);
    setS((cur) => startDrawing(cur, Date.now(), timerOn ? ROUND_MS : null));
    setNow(Date.now());
    play('move');
  };
  const next = () => {
    setRevealed(false);
    setSkipped(false);
    setS((cur) => nextRound(cur));
  };
  const restart = () => {
    setS(fresh());
    setStrokes([]);
    setRevealed(false);
    setSkipped(false);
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
      <PlayerBar profiles={profiles} seats={seats} active={s.phase === 'over' ? null : s.drawer} badges={badges} activeLabel={() => 'Drawing'} />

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
                {!skipped && (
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
          <TurnTimer remaining={s.endsAt === null ? null : Math.max(0, s.endsAt - now)} total={ROUND_MS} />
          <div className="sk-status">
            <span>
              <b>{drawer.name}</b> is drawing
            </span>
            <button
              className="sk-btn"
              onPointerDown={() => setPeek(true)}
              onPointerUp={() => setPeek(false)}
              onPointerLeave={() => setPeek(false)}
              onKeyDown={(e) => e.key === ' ' && setPeek(true)}
              onKeyUp={() => setPeek(false)}
            >
              Hold to peek
            </button>
          </div>
          <p className="sk-blanks" aria-label={`${s.word.replace(/\s+/g, '').length} letters`}>
            {peek ? s.word : blanks(s.word)}
          </p>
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
                      play('capture');
                    }}
                  >
                    {p.name}
                    {s.correct.find((c) => c.seat === i) ? ` +${s.correct.find((c) => c.seat === i)!.points}` : ''}
                  </button>
                ),
              )}
            </div>
          </section>
          <SketchCanvas strokes={strokes} onStroke={(st) => setStrokes((ss) => [...ss, st])} ink={ink} brush={brush} />
          <Tools ink={ink} brush={brush} onInk={setInk} onBrush={setBrush} onUndo={() => setStrokes((ss) => ss.slice(0, -1))} onClear={() => setStrokes([])} />
          <div className="actions">
            <button className="secondary" onClick={() => setS((cur) => giveUp(cur))}>
              {s.correct.length ? 'End round' : 'Nobody got it — end round'}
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

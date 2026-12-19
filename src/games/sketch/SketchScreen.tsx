import { rememberSketchWords } from './recent';
import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { SeatController } from '../../engine/session';
import { cryptoRng } from '../../engine/rng';
import { PlayerBar, ResultPanel } from '../../ui/GameChrome';
import type { PlayerProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { Countdown, LastTen, PassScreen, RoundBurst } from './RoundFx';
import { PLAYER_COLOURS } from '../../ui/players';
import { SketchCanvas, Tools, type ShapeId } from './Canvas';
import { ROUND_MS, canSkipWord, countingDown, drawerEarned, createGame, giveUp, issuedPrompts, markCorrect, matchOver, nextRound, parseSketchMatch, skipWord, startDrawing, tick, winners, type SketchState, type Stroke } from './rules';
import { gameNow } from '../../ui/gameClock';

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
  theme = 'Everyday things',
  promptHistory,
  rounds,
  onExit,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  words: string[];
  theme?: string;
  promptHistory: RefObject<string[]>;
  rounds?: string;
  onExit: () => void;
}) {
  const fresh = (history: string[]) => {
    const match = parseSketchMatch(rounds, profiles.length);
    return createGame(profiles.length, words, cryptoRng(), undefined, history, match.rounds, match.targetScore);
  };
  const [s, setS] = useState<SketchState>(() => fresh(promptHistory.current));
  const [revealed, setRevealed] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [peek, setPeek] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [ink, setInk] = useState('#111827');
  const [brush, setBrush] = useState(0.018);
  const [shape, setShape] = useState<ShapeId>('free');
  const [now, setNow] = useState(() => gameNow());

  useEffect(() => {
    if (s.promptHistory) promptHistory.current = s.promptHistory;
    rememberSketchWords([s.word]);
  }, [s.promptHistory, promptHistory]);

  // Round clock.
  useEffect(() => {
    if (s.phase !== 'drawing' || (s.endsAt === null && !countingDown(s, gameNow()))) return;
    const id = setInterval(() => {
      const t = gameNow();
      setNow(t);
      setS((cur) => {
        const next = tick(cur, t);
        if (next !== cur) play('timeout', 'sketch');
        return next;
      });
    }, 100);
    return () => clearInterval(id);
  }, [s.phase, s.endsAt]);

  useEffect(() => {
    if (s.phase === 'over') play('win', 'sketch');
  }, [s.phase]);

  const drawer = profiles[s.drawer]!;
  const counting = countingDown(s, now);
  const left = s.endsAt === null ? null : Math.max(0, s.endsAt - Math.max(now, s.startedAt ?? now));
  const status = useMemo(() => (s.phase === 'over' ? { kind: 'won' as const, winners: winners(s) } : { kind: 'playing' as const }), [s]);
  const badges = Object.fromEntries(s.scores.map((v, i) => [i, `${v} pts${i === s.drawer && s.phase !== 'over' ? ' · drawing' : ''}`]));

  const begin = () => {
    setStrokes([]);
    setS((cur) => startDrawing(cur, gameNow(), timerOn ? ROUND_MS : null));
    setNow(gameNow());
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
          {s.targetScore
            ? `Sketch It · Point Race (First to ${s.targetScore})`
            : `Sketch It · Round ${Math.min(s.round, s.totalRounds)} of ${s.totalRounds}`}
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

      {s.phase === 'reveal' &&
        (!revealed ? (
          <PassScreen profile={drawer} onReady={() => setRevealed(true)} />
        ) : (
          <section className="sk-card">
            <div className="sk-theme-pill">Theme · <b>{theme}</b></div>
            <p className="sk-label">Your word</p>
            <p className="sk-word">{s.word}</p>
            <p>Draw it — no letters or numbers. Everyone else shouts guesses. The moment someone gets it, tap their name.</p>
            <div className="actions">
              <button className="primary" onClick={begin}>
                Ready — start the countdown
              </button>
              {!skipped && canSkipWord(s) && (
                <button
                  className="secondary"
                  onClick={() => {
                    setSkipped(true);
                    setS((cur) => skipWord(cur));
                  }}
                >
                  Skip this word (−5 pts)
                </button>
              )}
            </div>
          </section>
        ))}

      {s.phase === 'drawing' && (
        <>
          <div className="sk-statusrow">
            <span className="sk-turnpill me">
              <i aria-hidden /> ✎ {drawer.name} is drawing
            </span>
            {left !== null && (
              <span className={`sk-clock ${!counting && left <= 10000 ? 'low' : ''}`} role="timer" aria-label={`${Math.ceil(left / 1000)} seconds left`}>
                ◷ {Math.floor(Math.ceil(left / 1000) / 60)}:{String(Math.ceil(left / 1000) % 60).padStart(2, '0')}
              </span>
            )}
            {left !== null && !counting && <LastTen msLeft={left} />}
          </div>
          <div className="sk-theme-bar" aria-label={`Theme: ${theme}`}>
            <span>Theme</span>
            <strong>{theme}</strong>
          </div>
          <section className="sk-prompt" aria-label="Secret word">
            <div className="sk-prompt-inline">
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
              {s.targetScore ? `Point Race · First to ${s.targetScore}` : `Round ${Math.min(s.round, s.totalRounds)} / ${s.totalRounds}`}
            </span>
            <SketchCanvas strokes={strokes} onStroke={(st) => setStrokes((ss) => [...ss, st])} ink={ink} brush={brush} shape={shape} disabled={counting} />
            {counting && <Countdown msToGo={(s.startedAt ?? now) - now} />}
          </div>
          <Tools ink={ink} brush={brush} shape={shape} onInk={setInk} onBrush={setBrush} onShape={setShape} onUndo={() => setStrokes((ss) => ss.slice(0, -1))} onClear={() => setStrokes([])} />
          <section className="sk-who">
            <h2>Got it? Tap who guessed first:</h2>
            <div className="sk-names">
              {profiles.map((p, i) =>
                i === s.drawer ? null : (
                  <button
                    key={i}
                    className={`chip wide sk-name ${s.correct.some((c) => c.seat === i) ? 'on' : ''}`}
                    disabled={counting || s.correct.some((c) => c.seat === i)}
                    onClick={() => {
                      setS((cur) => markCorrect(cur, i, gameNow()));
                    }}
                  >
                    {p.name}

                  </button>
                ),
              )}
            </div>
          </section>
          <div className="sk-foot">
            <button className="sk-done" onClick={() => setS((cur) => giveUp(cur))}>
              Nobody can get it — end round
            </button>
          </div>
        </>
      )}

      {s.phase === 'roundEnd' && s.correct.length > 0 && (
        <RoundBurst
          roundKey={`r${s.round}`}
          guesser={profiles[s.correct[0]!.seat]!.name}
          colour={PLAYER_COLOURS.find((c) => c.id === profiles[s.correct[0]!.seat]?.colour)?.hex ?? '#e05a47'}
          points={s.correct[0]!.points}
          quick={!!s.correct[0]!.quick}
          drawer={profiles[s.drawer]!.name}
          drawerPoints={drawerEarned(s)}
        />
      )}
      {s.phase === 'roundEnd' && (
        <section className="sk-card">
          <p className="sk-label">{s.ended === 'time' ? "Time's up! The word was" : 'The word was'}</p>
          <p className="sk-word">{s.word}</p>
          <SketchCanvas strokes={strokes} disabled />
          <ul className="sk-round">
            {s.correct.length === 0 && <li>Nobody got it this time.</li>}
            {s.correct.map((c) => (
              <li key={c.seat}>
                {profiles[c.seat]!.name} got it +{c.points}{c.quick ? ' ⚡ quick bonus' : ''}
              </li>
            ))}
            {s.correct.length > 0 && (
              <li>
                {drawer.name} (drawer) +{drawerEarned(s)}
              </li>
            )}
          </ul>
          <button className="primary sk-passbtn" onClick={next}>
            {matchOver(s) ? 'Finish game' : `Pass the phone to ${profiles[(s.drawer + 1) % profiles.length]!.name} →`}
          </button>
        </section>
      )}

      {s.phase === 'over' && <SketchCanvas strokes={strokes} disabled />}
    </main>
  );
}

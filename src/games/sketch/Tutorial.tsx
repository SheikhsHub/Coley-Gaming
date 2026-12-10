import { useState } from 'react';
import { play } from '../../ui/sound';
import { SketchCanvas, Tools } from './Canvas';
import { DRAWER_POINTS, GUESS_POINTS, type Stroke } from './rules';

const STEPS = [
  {
    title: 'Draw',
    ask: 'One player draws a secret word; everyone else guesses. Try it: draw a sun — any line will do.',
    after: 'Nice. Pick colours and brush sizes below; Undo takes back the last line. No letters or numbers allowed in your drawings!',
  },
  {
    title: 'Keep it secret',
    ask: 'When it is your turn, the others look away while you see your word. Tap the button to see a practice word.',
    after: 'Remember it — the word hides once you start drawing. Hold “Hold to peek” if you forget. You may skip one word per turn.',
  },
  {
    title: 'Who got it?',
    ask: 'On one screen, guessers shout their answers. When someone gets it, the drawer taps their name. Tap Mia, who guessed first.',
    after: `Mia gets ${GUESS_POINTS[0]} for the fastest guess (then ${GUESS_POINTS[1]}, ${GUESS_POINTS[2]} for the next ones), and the drawer gets ${DRAWER_POINTS} for each correct guess. Rounds last 60 seconds. Highest score after everyone has drawn twice wins.`,
  },
] as const;

export function SketchTutorial({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0);
  const [done, setDone] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [ink, setInk] = useState('#f59e0b');
  const [brush, setBrush] = useState(0.018);
  const step = STEPS[i]!;
  const finish = () => {
    setDone(true);
    play('capture');
  };

  return (
    <main className="play theme-sketch tutorial">
      <div className="play-bar">
        <button className="ghost" onClick={onDone}>
          ← Back
        </button>
        <h1>How to play Sketch It</h1>
      </div>
      <ol className="steps-dots" aria-label={`Step ${i + 1} of ${STEPS.length}`}>
        {STEPS.map((_, n) => (
          <li key={n} className={n === i ? 'on' : n < i ? 'done' : ''} />
        ))}
      </ol>
      <section className="coach" aria-live="polite">
        <h2>{step.title}</h2>
        <p>{done ? step.after : step.ask}</p>
      </section>

      {i === 0 && (
        <>
          <SketchCanvas
            strokes={strokes}
            ink={ink}
            brush={brush}
            onStroke={(s) => {
              setStrokes((ss) => [...ss, s]);
              if (!done) finish();
            }}
          />
          <Tools ink={ink} brush={brush} onInk={setInk} onBrush={setBrush} onUndo={() => setStrokes((ss) => ss.slice(0, -1))} onClear={() => setStrokes([])} />
        </>
      )}
      {i === 1 && (
        <section className="sk-card">
          {done ? (
            <>
              <p className="sk-label">Your word</p>
              <p className="sk-word">beach ball</p>
            </>
          ) : (
            <button className="primary" onClick={finish}>
              I'm the drawer — show my word
            </button>
          )}
        </section>
      )}
      {i === 2 && (
        <section className="sk-who">
          <h2>Who guessed it?</h2>
          <div className="sk-names">
            {['Mia', 'Dre'].map((n) => (
              <button key={n} className={`chip wide sk-name ${done && n === 'Mia' ? 'on' : ''}`} disabled={done || n !== 'Mia'} onClick={finish}>
                {n}
                {done && n === 'Mia' ? ` +${GUESS_POINTS[0]}` : ''}
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="actions">
        {i > 0 && (
          <button
            className="secondary"
            onClick={() => {
              setI(i - 1);
              setDone(false);
            }}
          >
            Back
          </button>
        )}
        {done && i < STEPS.length - 1 && (
          <button
            className="primary"
            onClick={() => {
              setI(i + 1);
              setDone(false);
            }}
          >
            Next
          </button>
        )}
        {done && i === STEPS.length - 1 && (
          <button className="primary" onClick={onDone}>
            Got it — set up a game
          </button>
        )}
      </div>
    </main>
  );
}

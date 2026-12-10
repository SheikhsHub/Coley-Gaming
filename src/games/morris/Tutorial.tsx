import { useState } from 'react';
import { defaultProfile, type PlayerProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { MorrisBoard } from './Board';
import { applyMove, createState, legalMoves, type MorrisMove, type MorrisState } from './rules';

function pos(mine: number[], theirs: number[], inHand: [number, number]): MorrisState {
  const s = createState();
  mine.forEach((p) => (s.points[p] = 0));
  theirs.forEach((p) => (s.points[p] = 1));
  return { ...s, inHand };
}

interface Step {
  title: string;
  ask: string;
  after: string;
  build: () => MorrisState;
  /** Only these moves are allowed; omitted = any legal move. */
  only?: (m: MorrisMove) => boolean;
  hint?: number[];
}

const STEPS: Step[] = [
  {
    title: 'The board',
    ask: 'Each player has nine pieces. You take turns placing them on the points where lines meet. Tap any empty point.',
    after: 'Placed. Pieces in your hand are shown under the board. Once everyone has placed all nine, the game changes.',
    build: () => createState(),
  },
  {
    title: 'Make a mill',
    ask: 'Three of your pieces in a straight line is a mill. You have two along the top. Place on the glowing point to finish the row.',
    after: 'Every mill lets you take one of your opponent’s pieces off the board. That is how you win.',
    build: () => pos([0, 1], [12, 20], [7, 7]),
    only: (m) => m.to === 2,
    hint: [2],
  },
  {
    title: 'Mills protect pieces',
    ask: 'Make the mill again. This time they have their own mill — pieces in a mill are safe, so only their loose piece can be taken.',
    after: 'Right: you may only take a piece from a mill when all of their pieces are in mills.',
    build: () => pos([0, 1], [8, 9, 10, 22], [6, 5]),
    only: (m) => m.to === 2,
    hint: [2],
  },
  {
    title: 'Moving',
    ask: 'All pieces are placed, so now you slide one piece at a time along a line to the next empty point. Tap a piece, then where it goes.',
    after: 'Tip: moving a piece out of a mill and back in makes the mill again — and takes another piece.',
    build: () => pos([0, 9, 13, 20, 4], [6, 22, 17, 11, 15], [0, 0]),
  },
  {
    title: 'Flying',
    ask: 'Down to three pieces? Then you can fly: move any piece to any empty point. Try it — fly a piece anywhere.',
    after: 'Flying gives the player who is behind a fighting chance.',
    build: () => pos([0, 9, 20], [6, 22, 17, 11, 15], [0, 0]),
  },
  {
    title: 'Winning',
    ask: 'They have only three pieces left. Close your mill on the glowing point and take one — leaving them with two.',
    after: 'With two pieces left they cannot make a mill, so you win. You also win if they have no legal move.',
    build: () => pos([0, 1, 3, 14], [10, 22, 17], [0, 0]),
    only: (m) => m.from === 3 && m.to === 2,
    hint: [2],
  },
];

const PROFILES: PlayerProfile[] = [{ ...defaultProfile(0), name: 'You' }, { ...defaultProfile(1), name: 'Friend' }];

export function MorrisTutorial({ onDone, onPractice }: { onDone: () => void; onPractice: () => void }) {
  const [i, setI] = useState(0);
  const step = STEPS[i]!;
  const [state, setState] = useState<MorrisState>(step.build);
  const [done, setDone] = useState(false);

  const goTo = (n: number) => {
    setI(n);
    setState(STEPS[n]!.build());
    setDone(false);
  };
  const moves = done ? [] : legalMoves(state).filter((m) => !step.only || step.only(m));

  return (
    <main className="play theme-morris tutorial">
      <div className="play-bar">
        <button className="ghost" onClick={onDone}>
          ← Back
        </button>
        <h1>How to play</h1>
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
      <div className="board-wrap">
        <MorrisBoard
          state={state}
          profiles={PROFILES}
          moves={moves}
          hint={done ? [] : step.hint}
          onMove={(m) => {
            const t = applyMove(state, 0, m);
            setState(t.state);
            setDone(true);
            const kinds = t.events.map((e) => e.kind);
            play(kinds.includes('win') ? 'win' : kinds.includes('remove') ? 'capture' : 'move');
          }}
        />
      </div>
      <div className="actions">
        {i > 0 && (
          <button className="secondary" onClick={() => goTo(i - 1)}>
            Back
          </button>
        )}
        {done && i < STEPS.length - 1 && (
          <button className="primary" onClick={() => goTo(i + 1)}>
            Next
          </button>
        )}
        {done && i === STEPS.length - 1 && (
          <button className="primary" onClick={onPractice}>
            Play a practice game with a coach
          </button>
        )}
      </div>
    </main>
  );
}

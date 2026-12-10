import { useState } from 'react';
import type { Rng } from '../../engine/types';
import { defaultProfile, type PlayerProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { Board } from './Board';
import { applyMove, createState, type UtttState } from './rules';

interface Step {
  title: string;
  ask: string;
  after: string;
  build: () => UtttState;
  /** Squares that count as the right answer; omitted = any legal square. */
  targets?: number[];
  showMines?: boolean;
}

const FLIP: Rng = () => 0.1;

function withMarks(marks: Record<number, number>, patch: Partial<UtttState> = {}, mines: number[] = []): UtttState {
  const s = createState(2, mines);
  for (const [cell, seat] of Object.entries(marks)) s.cells[Number(cell)] = seat;
  return { ...s, ...patch };
}

const STEPS: Step[] = [
  {
    title: 'Nine boards in one',
    ask: 'The big board is made of nine small tic tac toe boards. Tap any square to place your mark.',
    after: 'Nice. The square you pick matters more than you think — next step shows why.',
    build: () => createState(2, []),
  },
  {
    title: 'You choose where they play',
    ask: 'Your friend played the top-right square of their board, so you must play in the top-right board. It is glowing. Tap a square inside it.',
    after: 'Every square you play sends your opponent to the matching board. Top-left square → top-left board, centre → centre, and so on.',
    build: () => withMarks({ 38: 1 }, { forced: 2, lastMove: 38 }),
  },
  {
    title: 'Win a small board',
    ask: 'Three in a row wins a small board. You have two in the top row of this board — tap the square that finishes it.',
    after: 'That board is yours now. Nobody can play in it again. If someone is sent to a finished board, they may play in any open board.',
    build: () => withMarks({ 0: 0, 1: 0, 3: 1, 4: 1 }, { forced: 0 }),
    targets: [2],
  },
  {
    title: 'Win the game',
    ask: 'Win three small boards in a row on the big board. You own the top-left and top-middle boards. Finish the top-right one.',
    after: 'Three boards in a row — that is the game. If the big board fills up first, whoever won the most small boards wins.',
    build: () => withMarks({ 18: 0, 19: 0, 22: 1, 24: 1 }, { boards: [0, 0, null, 1, 1, null, null, null, null], forced: 2 }),
    targets: [20],
  },
  {
    title: 'Hidden mines',
    ask: 'Each small board hides one mine. In a real game you cannot see them — here we show one in the centre. Tap it.',
    after:
      'Boom! A mine sets off one trap at random: your mark flips to the other player, you lose your next turn, or your mark is wiped off. At the start you see a lock code; at the end the mines are revealed and the code proves they never moved.',
    build: () => withMarks({}, { forced: 4 }, [40]),
    targets: [40],
    showMines: true,
  },
];

const PROFILES: PlayerProfile[] = [{ ...defaultProfile(0), name: 'You' }, { ...defaultProfile(1), name: 'Friend' }];

export function UtttTutorial({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0);
  const step = STEPS[i]!;
  const [state, setState] = useState<UtttState>(step.build);
  const [done, setDone] = useState(false);
  const [wrong, setWrong] = useState(false);

  const goTo = (n: number) => {
    setI(n);
    setState(STEPS[n]!.build());
    setDone(false);
    setWrong(false);
  };

  const tap = (cell: number) => {
    if (done) return;
    if (step.targets && !step.targets.includes(cell)) {
      setWrong(true);
      return;
    }
    const t = applyMove(state, 0, cell, FLIP);
    setState(t.state);
    setDone(true);
    setWrong(false);
    const kinds = t.events.map((e) => e.kind);
    play(kinds.includes('mine') ? 'explosion' : kinds.includes('win') ? 'win' : kinds.includes('board-won') ? 'capture' : 'move');
  };

  return (
    <main className="play theme-uttt tutorial">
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
        {wrong && <p className="warn">Not that one — look for the pulsing square.</p>}
      </section>
      <div className="board-wrap">
        <Board
          state={state}
          profiles={PROFILES}
          interactive={!done}
          onCell={tap}
          showMines={step.showMines}
          hint={wrong ? step.targets : undefined}
          boom={done && step.showMines ? 40 : null}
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
          <button className="primary" onClick={onDone}>
            I'm ready to play
          </button>
        )}
      </div>
    </main>
  );
}

import { useState } from 'react';
import { play } from '../../ui/sound';
import { Placer } from './Placer';
import { SIZE, applyMove, cellsOf, createState, idx, type CorneredState, type PlaceMove } from './rules';

/** Applies scripted moves (any colour) to build a lesson position. */
function build(moves: [number, number, number, number][], turn = 0): CorneredState {
  let s = createState(4);
  for (const [piece, o, row, col] of moves) {
    // Skip colours until the scripted colour is to move.
    s = applyMove(s, s.seatOf[s.turn]!, { kind: 'place', piece, orient: o, row, col }).state;
  }
  return { ...s, turn };
}

const sameCells = (m: PlaceMove, target: number[]) => {
  const a = cellsOf(m).sort((x, y) => x - y);
  const b = target.slice().sort((x, y) => x - y);
  return a.length === b.length && a.every((v, i) => v === b[i]);
};

interface Step {
  title: string;
  ask: string;
  after: string;
  build: () => CorneredState;
  target?: number[];
  hint?: number[];
  check?: (m: PlaceMove) => string | null;
}

// After one round of monominoes in each corner, blue has a piece at (0,0).
const ROUND1: [number, number, number, number][] = [
  [5, 0, 0, 0], // blue: 4-square L down the left edge, foot at (2,1)
  [0, 0, 0, SIZE - 1],
  [0, 0, SIZE - 1, SIZE - 1],
  [0, 0, SIZE - 1, 0],
];

// The 5-square L must be turned and mirrored to fit these squares.
const TURN_TARGET = [idx(3, 2), idx(3, 3), idx(3, 4), idx(3, 5), idx(4, 2)];

/** A hand-built position: colour → [piece, cells] already on the board. */
function manual(placed: Record<number, [number, [number, number][]][]>): CorneredState {
  const s = createState(4);
  const board = s.board.slice();
  const remaining = s.remaining.map((r) => r.slice());
  for (const [colour, list] of Object.entries(placed))
    for (const [piece, cells] of list) {
      remaining[Number(colour)]![piece] = false;
      for (const [r, c] of cells) board[idx(r, c)] = Number(colour);
    }
  return { ...s, board, remaining, moves: 8 };
}

const BLOCK_POS = () =>
  manual({
    0: [
      [5, [[0, 0], [1, 0], [2, 0], [2, 1]]],
      [1, [[3, 2], [3, 3]]],
    ],
    1: [
      [11, [[0, 19], [1, 19], [2, 19], [3, 19], [2, 18]]],
      [9, [[5, 6], [5, 7], [5, 8], [5, 9], [5, 10]]],
    ],
  });

const STEPS: Step[] = [
  {
    title: 'Start in your corner',
    ask: 'You are Blue. Each colour starts in its own corner. Pick any piece, then tap or drag it on the board so it covers your glowing top-left corner square, and place it.',
    after: 'Your first piece is down. Big pieces first is a good habit — they are the hardest to fit later.',
    build: () => createState(4),
    hint: [idx(0, 0)],
  },
  {
    title: 'Corners touch, sides never',
    ask: 'Every new piece must touch one of your own pieces at a corner (the dots), and must never touch your own colour along a side. Try placing a piece next to yours — the message tells you why it does or doesn’t fit.',
    after: 'That is the whole rule. Other colours may touch you on any side — only your own colour is restricted.',
    build: () => build(ROUND1),
  },
  {
    title: 'Rotate and flip',
    ask: 'Fit the 5-square L piece exactly into the outlined squares. Tap the selected piece (or Rotate) to turn it, and Flip to mirror it.',
    after: 'Turning and mirroring lets one piece fit many spaces. Drag on the board to slide the piece around.',
    build: () => build(ROUND1),
    target: TURN_TARGET,
    check: (m) => (m.piece === 10 ? (sameCells(m, TURN_TARGET) ? null : 'Close — make it cover exactly the outlined squares.') : 'Use the 5-square L piece for this one.'),
  },
  {
    title: 'Block the others',
    ask: 'Yellow’s long piece could grow toward you through the outlined square. Place any blue piece that covers that square — try the straight 3-square piece.',
    after: 'Blocked! Grabbing the squares other colours need is half the game. When a colour has nowhere left to fit a piece, it is out.',
    build: BLOCK_POS,
    hint: [idx(4, 5)],
    target: [idx(4, 5)],
    check: (m) => (cellsOf(m).includes(idx(4, 5)) ? null : 'Cover the outlined square to block Yellow.'),
  },
];

export function CorneredTutorial({ onDone, onPractice }: { onDone: () => void; onPractice: () => void }) {
  const [i, setI] = useState(0);
  const [state, setState] = useState<CorneredState>(() => STEPS[0]!.build());
  const [done, setDone] = useState(false);
  const step = STEPS[i];
  const goTo = (n: number) => {
    setI(n);
    setDone(false);
    if (STEPS[n]) setState(STEPS[n]!.build());
  };

  return (
    <main className="play theme-cornered tutorial">
      <div className="play-bar">
        <button className="ghost" onClick={onDone}>
          ← Back
        </button>
        <h1>How to play Cornered</h1>
      </div>
      <ol className="steps-dots" aria-label={`Step ${i + 1} of ${STEPS.length + 1}`}>
        {[...STEPS, null].map((_, n) => (
          <li key={n} className={n === i ? 'on' : n < i ? 'done' : ''} />
        ))}
      </ol>
      {step ? (
        <>
          <section className="coach" aria-live="polite">
            <h2>{step.title}</h2>
            <p>{done ? step.after : step.ask}</p>
          </section>
          <Placer
            state={state}
            colour={0}
            active={!done}
            hint={step.hint}
            target={step.target}
            check={step.check}
            onPlace={(m) => {
              setState(applyMove({ ...state, turn: 0 }, 0, m).state);
              setDone(true);
              play('capture');
            }}
          />
        </>
      ) : (
        <section className="coach">
          <h2>Scoring</h2>
          <p>The game ends when no colour can fit another piece. Count the squares on the pieces you have left: the lowest number wins. Placing all 21 pieces leaves zero.</p>
          <p>With two players, each controls two colours (Blue and Red, or Yellow and Green) and adds both totals. With three, three colours are used.</p>
        </section>
      )}
      <div className="actions">
        {i > 0 && (
          <button className="secondary" onClick={() => goTo(i - 1)}>
            Back
          </button>
        )}
        {(done || !step) && i < STEPS.length && (
          <button className="primary" onClick={() => goTo(i + 1)}>
            Next
          </button>
        )}
        {!step && (
          <button className="primary" onClick={onPractice}>
            Play a practice game with a coach
          </button>
        )}
      </div>
    </main>
  );
}

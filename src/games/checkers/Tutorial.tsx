import { useState } from 'react';
import type { Rng } from '../../engine/types';
import { defaultProfile, type PlayerProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { CheckersBoard } from './Board';
import { applyMove, createState, legalMoves, type CheckersState, type Piece } from './rules';

const sq = (r: number, c: number) => r * 8 + c;
const man = (seat: number): Piece => ({ seat, king: false });
const HOME: Rng = () => 0.9;

/** A position; `mines` are the friend's mines (shown here, hidden in a real game). */
function position(pieces: [number, Piece][], mines: number[] = []): CheckersState {
  const s = createState(mines.length ? 'modern' : 'classic');
  s.phase = 'play';
  s.mines = [[], mines];
  s.planted = [[], mines.slice()];
  s.board = Array(64).fill(null);
  for (const [at, p] of pieces) s.board[at] = p;
  return s;
}

interface Step {
  title: string;
  ask: string;
  after: string;
  build: () => CheckersState;
  showMines?: boolean;
  shield?: boolean;
  /** Only moves ending on this square are offered. */
  only?: number;
}

const STEPS: Step[] = [
  {
    title: 'Moving',
    ask: 'Pieces move one square diagonally forward, on the dark squares. Tap one of your pieces, then a glowing square.',
    after: 'That is a normal move. Pieces only go forward until they become kings.',
    build: () => position([[sq(5, 2), man(0)], [sq(5, 4), man(0)], [sq(1, 2), man(1)], [sq(1, 6), man(1)]]),
  },
  {
    title: 'Jumping is a must',
    ask: 'An enemy piece is right in front of you with an empty square behind it. When you can jump, you must. Jump it.',
    after: 'Captured! The jumped piece leaves the board.',
    build: () => position([[sq(5, 2), man(0)], [sq(6, 7), man(0)], [sq(4, 3), man(1)], [sq(0, 1), man(1)]]),
  },
  {
    title: 'Double jump',
    ask: 'After a jump, if you can jump again with the same piece, you keep going. Tap your piece, then each landing square.',
    after: 'Two pieces in one turn. Chains of jumps are where games are won.',
    build: () => position([[sq(7, 0), man(0)], [sq(6, 1), man(1)], [sq(4, 3), man(1)], [sq(0, 7), man(1)]]),
  },
  {
    title: 'Crowning a king',
    ask: 'Reach the far row and your piece becomes a king. Move your front piece onto the last row.',
    after: 'A king (★) can move and jump diagonally backwards as well as forwards.',
    build: () => position([[sq(1, 2), man(0)], [sq(6, 3), man(0)], [sq(4, 7), man(1)]]),
  },
  {
    title: 'Modern: planted mines',
    ask: 'In Modern, each player secretly plants 2 mines in their own half before the game. You never see your friend’s mines — here one is shown (✹). Step onto it.',
    after: 'Boom! An enemy mine blows your piece off the board. Your own mines never hurt you — only your friend’s pieces.',
    build: () => position([[sq(5, 2), man(0)], [sq(6, 5), man(0)], [sq(1, 0), man(1)]], [sq(4, 3)]),
    showMines: true,
    only: sq(4, 3),
  },
  {
    title: 'Modern: your shield',
    ask: 'Once per game you can switch on your shield (🛡) before a move. It is on for this move. Step onto the mine again.',
    after:
      'Defused! A shielded piece survives a mine, and it cannot be jumped until your next turn. You only get one shield per game, so save it for a king or a risky jump.',
    build: () => position([[sq(5, 2), man(0)], [sq(6, 5), man(0)], [sq(1, 0), man(1)]], [sq(4, 3)]),
    showMines: true,
    shield: true,
    only: sq(4, 3),
  },
];

const PROFILES: PlayerProfile[] = [{ ...defaultProfile(0), name: 'You' }, { ...defaultProfile(1), name: 'Friend' }];

export function CheckersTutorial({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0);
  const step = STEPS[i]!;
  const [state, setState] = useState<CheckersState>(step.build);
  const [done, setDone] = useState(false);

  const goTo = (n: number) => {
    setI(n);
    setState(STEPS[n]!.build());
    setDone(false);
  };

  return (
    <main className="play theme-checkers tutorial">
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
        <CheckersBoard
          state={state}
          profiles={PROFILES}
          moves={done ? [] : legalMoves(state).filter((m) => step.only === undefined || m.path[m.path.length - 1] === step.only)}
          mines={step.showMines ? state.mines[1] : []}
          onMove={(m) => {
            const t = applyMove(state, 0, step.shield ? { ...m, shield: true } : m, HOME);
            setState(t.state);
            setDone(true);
            const kinds = t.events.map((e) => e.kind);
            play(kinds.includes('mine') ? 'explosion' : kinds.includes('capture') || kinds.includes('crown') ? 'capture' : 'move');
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
          <button className="primary" onClick={onDone}>
            I'm ready to play
          </button>
        )}
      </div>
    </main>
  );
}

import { useState } from 'react';
import { play } from '../../ui/sound';
import { GoBoard } from './Board';
import { ScoreTable } from './GoScreen';
import { applyMove, createState, legalPlacements, type GoState } from './rules';

/** 9×9 position from rows of '.', 'B', 'W'. */
function pos(rows: string[], patch: Partial<GoState> = {}): GoState {
  const s = createState(9);
  rows.forEach((row, r) => [...row].forEach((ch, c) => (s.board[r * 9 + c] = ch === 'B' ? 0 : ch === 'W' ? 1 : null)));
  return { ...s, ...patch };
}
const at = (r: number, c: number) => r * 9 + c;

interface Step {
  title: string;
  ask: string;
  after: string;
  build: () => GoState;
  /** Allowed points; omitted = any legal point. Empty = pass only. */
  only?: number[];
  hint?: number[];
}

const SETTLED = Array.from({ length: 9 }, () => '.....B.W.');

const STEPS: Step[] = [
  {
    title: 'Stones',
    ask: 'You play Black and go first. Stones go on the points where lines cross, and they never move. Tap any point.',
    after: 'Good. The goal is to surround more of the board than your opponent.',
    build: () => createState(9),
  },
  {
    title: 'Liberties and capturing',
    ask: 'The empty points next to a stone are its liberties. This white stone has one liberty left. Take it to capture.',
    after: 'Captured! A stone or group with no liberties is taken off the board.',
    build: () => pos(['', '', '', '...B.....', '..BW.....', '...B.....']),
    only: [at(4, 4)],
    hint: [at(4, 4)],
  },
  {
    title: 'Saving a group',
    ask: 'Now your black stone is down to one liberty (in atari). Extend to the glowing point to give it more liberties.',
    after: 'Safe — your two stones are a group now and share their liberties. Connected stones are stronger.',
    build: () => pos(['', '', '', '...W.....', '..WB.....', '...W.....']),
    only: [at(4, 4)],
    hint: [at(4, 4)],
  },
  {
    title: 'Ko',
    ask: 'White just captured one of your stones at the glowing gap. You may not take back straight away — that would repeat the board forever. Play somewhere else first (anywhere glowing in the corner).',
    after: 'That is the ko rule: after a single-stone capture, the other player must play elsewhere for one turn before retaking.',
    build: () => {
      let s = pos(['', '', '.BW......', 'B.BW.....', '.BW......'], { turn: 1 });
      s = applyMove(s, 1, { kind: 'place', point: at(3, 1) }).state;
      return s;
    },
    only: [at(8, 8), at(8, 7), at(7, 8)],
    hint: [at(3, 2), at(8, 8), at(8, 7), at(7, 8)],
  },
  {
    title: 'Passing and scoring',
    ask: 'When neither player can gain anything, you both pass. White has passed — press Pass to end this game and see the score.',
    after:
      'Score = your stones + empty points only you surround. White gets 7.5 extra (komi) for going second. Before passing, capture any stones that cannot live.',
    build: () => pos(SETTLED, { passes: 1, lastMove: { kind: 'pass' } }),
    only: [],
  },
];

export function GoTutorial({ onDone, onPractice }: { onDone: () => void; onPractice: () => void }) {
  const [i, setI] = useState(0);
  const step = STEPS[i]!;
  const [state, setState] = useState<GoState>(step.build);
  const [done, setDone] = useState(false);

  const goTo = (n: number) => {
    setI(n);
    setState(STEPS[n]!.build());
    setDone(false);
  };
  const legal = done ? [] : legalPlacements(state).filter((p) => !step.only || step.only.includes(p));
  const act = (move: { kind: 'place'; point: number } | { kind: 'pass' }) => {
    const t = applyMove(state, state.turn, move);
    setState(t.state);
    setDone(true);
    const kinds = t.events.map((e) => e.kind);
    play(kinds.includes('win') ? 'win' : kinds.includes('capture') ? 'capture' : 'move');
  };

  return (
    <main className="play theme-go tutorial">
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
      {done && state.score && <ScoreTable s={state} names={['You', 'Friend']} />}
      <div className="board-wrap">
        <GoBoard state={state} legal={legal} onPlay={(p) => act({ kind: 'place', point: p })} hint={done ? [] : step.hint} showOwner={!!state.score} />
      </div>
      <div className="actions">
        {!done && step.only?.length === 0 && (
          <button className="primary" onClick={() => act({ kind: 'pass' })}>
            Pass
          </button>
        )}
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
            Play a 9×9 practice game with a coach
          </button>
        )}
      </div>
    </main>
  );
}

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { play } from '../../ui/sound';
import { TableBoard, type TableFrame } from './TableBoard';
import { SoloDash } from './DashScreen';
import { challengeDate, puzzleForDate, PUZZLES, todayKey } from './puzzles';
import { lineIndices, start, status, takeTurn, total, type Puzzle, type Slide } from './rules';
import { bestFor, puzzleLink, saveBest } from './share';

type Selection = { kind: 'daily'; date: string } | { kind: 'practice'; index: number } | { kind: 'dash' };
const GUIDE = [
  'Swipe up on the marked column to serve a plate.',
  'Serve the cup and napkin. Match the pieces each seat needs.',
  'Watch the first match set up another as the pieces fall.',
];
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function TableScreen({ date, dash, onExit, onCreateRoom, onCreateDashRoom }: { date?: string; dash?: boolean; onExit: () => void; onCreateRoom?: () => void; onCreateDashRoom?: () => void }) {
  const today = todayKey();
  const [selected, setSelected] = useState<Selection>(() => dash ? { kind: 'dash' } : { kind: 'daily', date: challengeDate(date) ?? today });
  const daily = selected.kind === 'daily' ? selected.date : null;
  const puzzle = daily ? puzzleForDate(daily) : PUZZLES[selected.kind === 'practice' ? selected.index : 0]!;
  return (
    <main className="play table-screen">
      <header className="table-header">
        <button className="ghost" onClick={onExit}>← Games</button>
        <h1>Set the Table</h1>
      </header>
      <div className="table-nav" role="group" aria-label="Puzzle mode">
        <button aria-pressed={daily !== null} onClick={() => setSelected({ kind: 'daily', date: today })}>Daily</button>
        <button aria-pressed={selected.kind === 'practice'} onClick={() => setSelected({ kind: 'practice', index: 0 })}>Puzzle book</button>
        <button aria-pressed={selected.kind === 'dash'} onClick={() => setSelected({ kind: 'dash' })}>Dine-In Dash</button>
      </div>
      {selected.kind === 'practice' && (
        <label className="table-picker">
          Puzzle
          <select value={selected.index} onChange={(ev) => setSelected({ kind: 'practice', index: Number(ev.target.value) })}>
            {PUZZLES.map((entry, i) => <option key={entry.title} value={i}>{i + 1}. {entry.title}</option>)}
          </select>
        </label>
      )}
      {selected.kind === 'dash' ? <SoloDash onCreateRoom={onCreateDashRoom} /> : <Round
        key={daily ?? selected.kind + ('index' in selected ? selected.index : '')}
        daily={daily}
        puzzle={puzzle}
        tutorial={selected.kind === 'practice' ? selected.index : -1}
        onNext={selected.kind === 'practice' && selected.index + 1 < PUZZLES.length ? () => setSelected({ kind: 'practice', index: selected.index + 1 }) : undefined}
        onCreateRoom={onCreateRoom}
      />}
    </main>
  );
}

function Round({ puzzle, daily, tutorial, onNext, onCreateRoom }: {
  puzzle: Puzzle;
  daily: string | null;
  tutorial: number;
  onNext?: () => void;
  onCreateRoom?: () => void;
}) {
  const initial = useMemo(() => start(puzzle), [puzzle]);
  const [game, setGame] = useState(initial);
  const [frame, setFrame] = useState<TableFrame | null>(null);
  const [selected, setSelected] = useState(tutorial === 0 ? 13 : 12);
  const [message, setMessage] = useState('');
  const [sharing, setSharing] = useState(false);
  const [manualLink, setManualLink] = useState('');
  const [best, setBest] = useState(() => daily ? bestFor(daily) : null);
  const timer = useRef<number | undefined>(undefined);
  const active = useRef(false);
  const result = status(game);
  const board = frame?.board ?? game.board;
  const needs = frame?.needs ?? game.needs;
  const served = needs.filter((count) => total(count) === 0).length;

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (manualLink) document.getElementById('table-copy-link')?.focus();
  }, [manualLink]);

  function move(slide: Slide) {
    if (active.current || result !== 'playing') return;
    const turn = takeTurn(game, slide);
    if (!turn) {
      setMessage('Those pieces are already in the same order.');
      return;
    }
    setMessage('');
    const end = () => {
      active.current = false;
      setFrame(null);
      setGame(turn.next);
      const newSeats = turn.next.needs.filter((seat) => total(seat) === 0).length - game.needs.filter((seat) => total(seat) === 0).length;
      if (status(turn.next) === 'won') {
        if (daily) setBest(saveBest(daily, turn.next.movesLeft));
        play('win', 'settable');
        setMessage('Every seat is served.');
      } else if (status(turn.next) === 'lost') {
        setMessage('Out of moves.');
      } else if (newSeats > 0) {
        setMessage(`${newSeats} ${newSeats === 1 ? 'seat' : 'seats'} served.`);
      } else if (turn.cascades.length) {
        setMessage(turn.cascades.length > 1 ? `${turn.cascades.length} matches in a row.` : 'Match made.');
      } else {
        setMessage('No match yet.');
      }
    };
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reducedMotion) return end();
    active.current = true;
    const later = (ms: number, next: () => void) => { timer.current = window.setTimeout(next, ms); };
    const motion: Record<number, CSSProperties> = {};
    for (const i of lineIndices(slide)) {
      motion[i] = { '--table-from-x': slide.axis === 'row' ? `${-slide.delta * 112}%` : '0%', '--table-from-y': slide.axis === 'column' ? `${-slide.delta * 112}%` : '0%' } as CSSProperties;
    }
    setFrame({ board: turn.moved, needs: game.needs, motion, key: 1 });
    if (!turn.cascades.length) play('move', 'settable');

    const { cascades, moved } = turn;
    function showCascade(i: number) {
      const step = cascades[i];
      if (!step || i >= 5) return end();
      const before = cascades[i - 1];
      setFrame({ board: before?.board ?? moved, needs: step.needs, clearing: step.matched, key: i * 2 + 2 });
      play('capture', 'settable');
      later(135, () => {
        const drops = Object.fromEntries(Object.entries(step.drops).map(([index, distance]) => [index, { '--table-from-y': `${-distance * 112}%` } as CSSProperties]));
        setFrame({ board: step.board, needs: step.needs, motion: drops, key: i * 2 + 3 });
        later(175, () => showCascade(i + 1));
      });
    }
    later(150, () => showCascade(0));
  }

  function replay() {
    window.clearTimeout(timer.current);
    active.current = false;
    setFrame(null);
    setGame(initial);
    setSelected(tutorial === 0 ? 13 : 12);
    setMessage('');
    setManualLink('');
  }

  async function share() {
    if (!daily || sharing) return;
    const url = puzzleLink(daily);
    const text = result === 'won' ? `I set the table with ${game.movesLeft} ${game.movesLeft === 1 ? 'move' : 'moves'} left. Can you beat it?` : 'Try this Set the Table puzzle on All Here.';
    setSharing(true);
    try {
      if (navigator.share) {
        try {
          await navigator.share({ title: 'Set the Table · All Here', text, url });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return;
        }
      }
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(`${text}\n${url}`);
          setMessage('Challenge link copied.');
          return;
        } catch {
          // The text field still provides a copy path.
        }
      }
      setManualLink(url);
    } finally {
      setSharing(false);
    }
  }

  return (
    <>
      <section className="table-summary" aria-label="Puzzle progress">
        <div>
          {daily && <span className="table-date">{dateFormat.format(new Date(daily + 'T00:00:00Z'))} · Daily challenge</span>}
          <h2>{puzzle.title}</h2>
          <span>{served} of {needs.length} seats served</span>
        </div>
        <div className={`table-moves${game.movesLeft === 1 || (frame && game.movesLeft === 2) ? ' last' : ''}`}>
          <strong>{game.movesLeft - (frame ? 1 : 0)}</strong><span>Moves left</span>
        </div>
      </section>

      <p className="table-instruction" id="table-instruction">{GUIDE[tutorial] ?? 'Swipe a row or column. Match three to serve a seat.'}</p>
      <TableBoard board={board} goals={initial.needs} needs={needs} frame={frame} selected={selected} setSelected={setSelected} onMove={move}
        disabled={result !== 'playing'} guideColumn={tutorial === 0 && game.movesLeft === puzzle.moves ? 3 : undefined} />

      <div className="table-actions">
        <p className="table-note" role="status">{message || (daily && best !== null ? `Your best: ${best} ${best === 1 ? 'move' : 'moves'} left.` : 'Tap a piece to use the arrow buttons.')}</p>
        {result !== 'playing' ? (
          <div className={`table-result ${result}`}>
            <h3>{result === 'won' ? 'The table is set!' : 'Out of moves'}</h3>
            <p>{result === 'won' ? `${game.movesLeft} ${game.movesLeft === 1 ? 'move' : 'moves'} left.` : `You served ${served} of ${needs.length} seats.`}</p>
          </div>
        ) : null}
        <div className="table-buttons">
          {onNext && result === 'won' && <button className="primary" onClick={onNext}>Next puzzle</button>}
          <button className={result === 'lost' ? 'primary' : 'secondary'} disabled={!!frame} onClick={replay}>
            {result === 'lost' ? 'Try again' : result === 'won' ? 'Play again' : 'Restart'}
          </button>
          {daily && <button className={result === 'won' ? 'primary' : 'secondary'} disabled={sharing || !!frame} onClick={() => void share()}>
            {result === 'won' ? 'Share result' : 'Share puzzle'}
          </button>}
          {result !== 'playing' && onCreateRoom && <button className="secondary" onClick={onCreateRoom}>Start a game night</button>}
        </div>
        {manualLink && <input id="table-copy-link" aria-label="Challenge link" readOnly value={manualLink} onFocus={(event) => event.target.select()} />}
      </div>
    </>
  );
}

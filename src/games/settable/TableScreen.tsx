import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { play } from '../../ui/sound';
import { Dish } from './Dish';
import { challengeDate, puzzleForDate, PUZZLES, todayKey } from './puzzles';
import { ITEMS, LABEL, SIZE, lineIndices, start, status, takeTurn, total, type Counts, type Item, type Puzzle, type Slide } from './rules';
import { bestFor, puzzleLink, saveBest } from './share';

type Selection = { kind: 'daily'; date: string } | { kind: 'practice'; index: number };
type Frame = { board: Item[]; needs: Counts[]; clearing?: number[]; motion?: Record<number, CSSProperties>; key: number };
const GUIDE = [
  'Swipe up on the marked column to serve a plate.',
  'Serve the cup and napkin. Match the pieces each seat needs.',
  'Watch the first match set up another as the pieces fall.',
];
const seatNames = ['Rose', 'Gold', 'Jade', 'Slate'];
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function TableScreen({ date, onExit, onCreateRoom }: { date?: string; onExit: () => void; onCreateRoom?: () => void }) {
  const today = todayKey();
  const [selected, setSelected] = useState<Selection>(() => ({ kind: 'daily', date: challengeDate(date) ?? today }));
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
        <button aria-pressed={daily === null} onClick={() => setSelected({ kind: 'practice', index: 0 })}>Puzzle book</button>
      </div>
      {selected.kind === 'practice' && (
        <label className="table-picker">
          Puzzle
          <select value={selected.index} onChange={(ev) => setSelected({ kind: 'practice', index: Number(ev.target.value) })}>
            {PUZZLES.map((entry, i) => <option key={entry.title} value={i}>{i + 1}. {entry.title}</option>)}
          </select>
        </label>
      )}
      <Round
        key={daily ?? selected.kind + ('index' in selected ? selected.index : '')}
        daily={daily}
        puzzle={puzzle}
        tutorial={selected.kind === 'practice' ? selected.index : -1}
        onNext={selected.kind === 'practice' && selected.index + 1 < PUZZLES.length ? () => setSelected({ kind: 'practice', index: selected.index + 1 }) : undefined}
        onCreateRoom={onCreateRoom}
      />
    </main>
  );
}

function Seat({ index, goal, need }: { index: number; goal: Counts; need: Counts }) {
  const served = total(need) === 0;
  const missing = ITEMS.flatMap((item) => need[item] ? [`${need[item]} ${LABEL[item]}${need[item] === 1 ? '' : 's'}`] : []);
  return (
    <li className={`table-seat seat-${index}${served ? ' served' : ''}`} aria-label={`${seatNames[index]} seat: ${served ? 'served' : 'needs ' + missing.join(', ')}`}>
      <span className="table-seat-name"><i aria-hidden="true" />{seatNames[index]}{served && <b aria-hidden="true">✓</b>}</span>
      <span className="table-seat-order" aria-hidden="true">
        {ITEMS.flatMap((item) => Array.from({ length: goal[item] }, (_, n) => (
          <span key={item + n} className={n < goal[item] - need[item] ? 'delivered' : 'waiting'}><Dish item={item} /></span>
        )))}
      </span>
    </li>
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
  const [frame, setFrame] = useState<Frame | null>(null);
  const [selected, setSelected] = useState(tutorial === 0 ? 13 : 12);
  const [message, setMessage] = useState('');
  const [sharing, setSharing] = useState(false);
  const [manualLink, setManualLink] = useState('');
  const [best, setBest] = useState(() => daily ? bestFor(daily) : null);
  const dragging = useRef<{ id: number; x: number; y: number; index: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const active = useRef(false);
  const suppressClick = useRef(false);
  const cells = useRef<Array<HTMLButtonElement | null>>([]);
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

  function choose(axis: Slide['axis'], delta: Slide['delta']) {
    move({ axis, delta, line: axis === 'row' ? Math.floor(selected / SIZE) : selected % SIZE });
  }

  function pointerDown(ev: PointerEvent<HTMLButtonElement>, index: number) {
    if (active.current || result !== 'playing' || !ev.isPrimary || ev.button !== 0) return;
    suppressClick.current = false;
    dragging.current = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, index };
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
  }

  function pointerUp(ev: PointerEvent<HTMLButtonElement>) {
    const from = dragging.current;
    if (!from || from.id !== ev.pointerId) return;
    dragging.current = null;
    const x = ev.clientX - from.x;
    const y = ev.clientY - from.y;
    if (Math.max(Math.abs(x), Math.abs(y)) < 16) return;
    suppressClick.current = true;
    setSelected(from.index);
    if (Math.abs(x) >= Math.abs(y)) move({ axis: 'row', line: Math.floor(from.index / SIZE), delta: x < 0 ? -1 : 1 });
    else move({ axis: 'column', line: from.index % SIZE, delta: y < 0 ? -1 : 1 });
  }

  function keyboard(ev: KeyboardEvent<HTMLButtonElement>, index: number) {
    const directions: Record<string, [Slide['axis'], Slide['delta']]> = { ArrowLeft: ['row', -1], ArrowRight: ['row', 1], ArrowUp: ['column', -1], ArrowDown: ['column', 1] };
    const direction = directions[ev.key];
    if (!direction || ev.altKey || ev.metaKey || ev.ctrlKey) return;
    ev.preventDefault();
    const [axis, delta] = direction;
    const col = index % SIZE;
    const row = Math.floor(index / SIZE);
    if (ev.shiftKey) return move({ axis, delta, line: axis === 'row' ? row : col });
    const next = axis === 'row' ? row * SIZE + (col + delta + SIZE) % SIZE : ((row + delta + SIZE) % SIZE) * SIZE + col;
    setSelected(next);
    cells.current[next]?.focus();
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
      <div className="table-felt">
        <ul className="table-seats" aria-label="Place settings">
          {initial.needs.map((goal, i) => <Seat key={i} index={i} goal={goal} need={needs[i]!} />)}
        </ul>
        <div className="table-grid" aria-label="Puzzle board" aria-describedby="table-instruction" role="group" aria-busy={!!frame}>
          {board.map((item, i) => (
            <button
              key={i} ref={(el) => { cells.current[i] = el; }}
              className={`table-cell${i === selected ? ' picked' : ''}${tutorial === 0 && game.movesLeft === puzzle.moves && i % SIZE === 3 ? ' guide' : ''}`}
              aria-label={`${LABEL[item]}, row ${Math.floor(i / SIZE) + 1}, column ${i % SIZE + 1}`}
              aria-pressed={selected === i}
              tabIndex={i === selected ? 0 : -1}
              onPointerDown={(ev) => pointerDown(ev, i)}
              onPointerUp={pointerUp}
              onPointerCancel={() => { dragging.current = null; }}
              onKeyDown={(ev) => keyboard(ev, i)}
              onClick={() => {
                if (suppressClick.current) { suppressClick.current = false; return; }
                setSelected(i);
              }}
            >
              <span key={frame?.key ?? 0} className={`table-cell-piece${frame?.clearing?.includes(i) ? ' clearing' : frame?.motion?.[i] ? ' moving' : ''}`} style={frame?.motion?.[i]}>
                <Dish item={item} />
              </span>
            </button>
          ))}
        </div>
        <div className="table-controls" aria-label="Slide the selected row or column" role="group">
          <button aria-label="Slide row left" disabled={!!frame || result !== 'playing'} onClick={() => choose('row', -1)}>←</button>
          <button aria-label="Slide column up" disabled={!!frame || result !== 'playing'} onClick={() => choose('column', -1)}>↑</button>
          <button aria-label="Slide column down" disabled={!!frame || result !== 'playing'} onClick={() => choose('column', 1)}>↓</button>
          <button aria-label="Slide row right" disabled={!!frame || result !== 'playing'} onClick={() => choose('row', 1)}>→</button>
        </div>
      </div>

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

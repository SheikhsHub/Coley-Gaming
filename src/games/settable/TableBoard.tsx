import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { Dish } from './Dish';
import { ITEMS, LABEL, total, type Counts, type Item, type Slide } from './rules';

export type TableFrame = { board: Item[]; needs: Counts[]; clearing?: number[]; motion?: Record<number, CSSProperties>; key: number };

const directions: Record<string, [Slide['axis'], Slide['delta']]> = {
  ArrowLeft: ['row', -1], ArrowRight: ['row', 1], ArrowUp: ['column', -1], ArrowDown: ['column', 1],
};
const seatNames = ['Rose', 'Gold', 'Jade', 'Slate'];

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

export function TableBoard({ board, goals, needs, frame, selected, setSelected, onMove, disabled = false, busy = false, guideColumn }: {
  board: Item[];
  goals: Counts[];
  needs: Counts[];
  frame?: TableFrame | null;
  selected: number;
  setSelected: (index: number) => void;
  onMove: (slide: Slide) => void;
  disabled?: boolean;
  busy?: boolean;
  guideColumn?: number;
}) {
  const size = Math.sqrt(board.length);
  const dragging = useRef<{ id: number; x: number; y: number; index: number } | null>(null);
  const suppressClick = useRef(false);
  const cells = useRef<Array<HTMLButtonElement | null>>([]);

  function choose(axis: Slide['axis'], delta: Slide['delta']) {
    onMove({ axis, delta, line: axis === 'row' ? Math.floor(selected / size) : selected % size });
  }

  function pointerDown(ev: PointerEvent<HTMLButtonElement>, index: number) {
    if (busy || disabled || frame || !ev.isPrimary || ev.button !== 0) return;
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
    if (Math.abs(x) >= Math.abs(y)) onMove({ axis: 'row', line: Math.floor(from.index / size), delta: x < 0 ? -1 : 1 });
    else onMove({ axis: 'column', line: from.index % size, delta: y < 0 ? -1 : 1 });
  }

  function keyboard(ev: KeyboardEvent<HTMLButtonElement>, index: number) {
    const direction = directions[ev.key];
    if (!direction || ev.altKey || ev.metaKey || ev.ctrlKey) return;
    ev.preventDefault();
    const [axis, delta] = direction;
    const col = index % size;
    const row = Math.floor(index / size);
    if (ev.shiftKey) {
      if (!busy && !disabled && !frame) onMove({ axis, delta, line: axis === 'row' ? row : col });
      return;
    }
    const next = axis === 'row' ? row * size + (col + delta + size) % size : ((row + delta + size) % size) * size + col;
    setSelected(next);
    cells.current[next]?.focus();
  }

  return (
    <div className="table-felt">
      <ul className="table-seats" aria-label="Place settings">
        {goals.map((goal, i) => <Seat key={i} index={i} goal={goal} need={needs[i]!} />)}
      </ul>
      <div className="table-grid" aria-label="Puzzle board" aria-describedby="table-instruction" role="group" aria-busy={busy || !!frame} style={{ '--table-size': size } as CSSProperties}>
        {board.map((item, i) => (
          <button
            key={i} ref={(el) => { cells.current[i] = el; }}
            className={`table-cell${i === selected ? ' picked' : ''}${guideColumn === i % size ? ' guide' : ''}`}
            aria-label={`${LABEL[item]}, row ${Math.floor(i / size) + 1}, column ${i % size + 1}`}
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
        <button aria-label="Slide row left" disabled={busy || disabled || !!frame} onClick={() => choose('row', -1)}>←</button>
        <button aria-label="Slide column up" disabled={busy || disabled || !!frame} onClick={() => choose('column', -1)}>↑</button>
        <button aria-label="Slide column down" disabled={busy || disabled || !!frame} onClick={() => choose('column', 1)}>↓</button>
        <button aria-label="Slide row right" disabled={busy || disabled || !!frame} onClick={() => choose('row', 1)}>→</button>
      </div>
    </div>
  );
}

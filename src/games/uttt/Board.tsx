import { BoardStamp } from '../../ui/BoardStamp';
import type { CSSProperties } from 'react';
import { Icon } from '../../ui/Icon';
import { colourHex, type PlayerProfile } from '../../ui/players';
import { GRID, legalMoves, type UtttState } from './rules';

export interface BoardProps {
  state: UtttState;
  profiles: PlayerProfile[];
  /** Taps are accepted only when true. */
  interactive: boolean;
  onCell: (cell: number) => void;
  /** Show every mine (game over, or practice). */
  showMines?: boolean;
  /** Cells to pulse as hints (tutorial). */
  hint?: number[];
  /** Cell that just set off a mine, for the burst animation. */
  boom?: number | null;
  boomKey?: number;
}

export function Board(props: BoardProps) {
  const { state } = props;
  const legal = new Set(props.interactive ? legalMoves(state) : []);
  return state.mode === 'nine' ? <NineBoard {...props} legal={legal} /> : <GridBoard {...props} legal={legal} />;
}

function Cell({
  cell,
  props,
  legal,
}: {
  cell: number;
  props: BoardProps;
  legal: Set<number>;
}) {
  const owner = props.state.cells[cell];
  const p = owner === null || owner === undefined ? undefined : props.profiles[owner];
  const isMine = props.showMines && props.state.mineMap.includes(cell);
  const spent = isMine && !props.state.mines.includes(cell);
  const cls = [
    'cell',
    legal.has(cell) ? 'legal' : '',
    props.state.lastMove === cell ? 'last' : '',
    props.hint?.includes(cell) ? 'hint' : '',
    props.boom === cell ? 'boom' : '',
  ].join(' ');
  return (
    <button
      key={props.boom === cell ? `b${props.boomKey}` : undefined}
      className={cls}
      disabled={!legal.has(cell)}
      onClick={() => props.onCell(cell)}
      aria-label={`Square ${cell + 1}${p ? `, ${p.name}` : ', empty'}${isMine ? ', mine' : ''}`}
      style={p ? ({ '--mark': colourHex(p.colour) } as CSSProperties) : undefined}
    >
      {p && (
        <span className="mark">
          <Icon id={p.icon} size={24} />
        </span>
      )}
      {isMine && !p && <span className={`mine-dot ${spent ? 'spent' : ''}`} aria-hidden>✹</span>}
      {isMine && p && <span className="mine-corner" aria-hidden>✹</span>}
    </button>
  );
}

function NineBoard(props: BoardProps & { legal: Set<number> }) {
  const { state, profiles } = props;
  return (
    <div className={`uttt-big ${state.forced !== null && state.result.kind === 'playing' ? 'focus' : ''}`} role="grid" aria-label="Ultimate tic tac toe board">
      {Array.from({ length: 9 }, (_, b) => {
        const res = state.boards[b];
        const winner = typeof res === 'number' ? profiles[res] : undefined;
        // The board the next move must go in, shown on every turn (the computer's too) so nobody has to hunt for it.
        const target = state.result.kind === 'playing' && res === null && (state.forced === null || state.forced === b);
        const active = props.interactive && target;
        return (
          <div
            key={b}
            className={`uttt-small ${active ? 'active' : ''} ${target ? 'target' : ''} ${res !== null ? 'decided' : ''}`}
            style={winner ? ({ '--mark': colourHex(winner.colour) } as CSSProperties) : undefined}
          >
            {Array.from({ length: 9 }, (_, c) => (
              <Cell key={c} cell={b * 9 + c} props={props} legal={props.legal} />
            ))}
            {winner && (
              <span className="board-owner" aria-label={`${winner.name} won this board`}>
                <Icon id={winner.icon} size={64} />
              </span>
            )}
            {res === 'draw' && <span className="board-owner draw">Full</span>}
          </div>
        );
      })}
    </div>
  );
}

/** The big board in four clear quarters, so it reads at a glance instead of as one flat sheet. */
function GridBoard(props: BoardProps & { legal: Set<number> }) {
  const half = GRID / 2;
  return (
    <div className="uttt-grid quarters" role="grid" aria-label="Big board">
      <BoardStamp size="22%" />
      {[0, 1, 2, 3].map((q) => (
        <div key={q} className="uttt-quarter" style={{ gridTemplateColumns: `repeat(${half}, 1fr)` }}>
          {Array.from({ length: half * half }, (_, k) => {
            const row = Math.floor(q / 2) * half + Math.floor(k / half);
            const col = (q % 2) * half + (k % half);
            const cell = row * GRID + col;
            return <Cell key={cell} cell={cell} props={props} legal={props.legal} />;
          })}
        </div>
      ))}
    </div>
  );
}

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
    <div className="uttt-big" role="grid" aria-label="Ultimate tic tac toe board">
      {Array.from({ length: 9 }, (_, b) => {
        const res = state.boards[b];
        const winner = typeof res === 'number' ? profiles[res] : undefined;
        const active = props.interactive && state.result.kind === 'playing' && res === null && (state.forced === null || state.forced === b);
        return (
          <div
            key={b}
            className={`uttt-small ${active ? 'active' : ''} ${res !== null ? 'decided' : ''}`}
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

function GridBoard(props: BoardProps & { legal: Set<number> }) {
  return (
    <div className="uttt-grid" style={{ gridTemplateColumns: `repeat(${GRID}, 1fr)` }} role="grid" aria-label="Four in a row board">
      {props.state.cells.map((_, i) => (
        <Cell key={i} cell={i} props={props} legal={props.legal} />
      ))}
    </div>
  );
}

import { useEffect, useState, type CSSProperties } from 'react';
import { colourHex, type PlayerProfile } from '../../ui/players';
import { ADJ, COORDS, type MorrisMove, type MorrisState } from './rules';

const STEP = 60;
const PAD = 30;
const xy = (p: number) => ({ x: PAD + COORDS[p]![0] * STEP, y: PAD + COORDS[p]![1] * STEP });

export interface MorrisBoardProps {
  state: MorrisState;
  profiles: PlayerProfile[];
  moves: MorrisMove[];
  onMove: (m: MorrisMove) => void;
  hint?: number[];
}

/** Tap flow: (pick a piece) → pick a point → (if a mill) pick a piece to take. */
export function MorrisBoard({ state, profiles, moves, onMove, hint = [] }: MorrisBoardProps) {
  const [from, setFrom] = useState<number | null>(null);
  const [to, setTo] = useState<number | null>(null);
  useEffect(() => {
    setFrom(null);
    setTo(null);
  }, [state]);

  const placing = moves.length > 0 && moves[0]!.from === null;
  const stage: 'from' | 'to' | 'remove' = to !== null ? 'remove' : placing || from !== null ? 'to' : 'from';
  const pool = moves.filter((m) => (placing || m.from === from) && (to === null || m.to === to));
  const choosable = new Set<number>(
    stage === 'from' ? moves.map((m) => m.from!) : stage === 'to' ? pool.map((m) => m.to) : pool.map((m) => m.remove!).filter((x) => x !== null),
  );

  const tap = (p: number) => {
    if (stage === 'remove') {
      const m = pool.find((x) => x.remove === p);
      if (m) onMove(m);
      return;
    }
    if (stage === 'to' && choosable.has(p)) {
      const options = pool.filter((m) => m.to === p);
      if (options.some((o) => o.remove !== null)) setTo(p); // a mill: choose what to take
      else onMove(options[0]!);
      return;
    }
    if (!placing && moves.some((m) => m.from === p)) {
      setFrom(p === from ? null : p);
      return;
    }
    setFrom(null);
  };

  const last = state.lastMove;
  const lines: [number, number][] = [];
  ADJ.forEach((ns, a) => ns.forEach((b) => a < b && lines.push([a, b])));
  const size = PAD * 2 + STEP * 6;

  return (
    <div className="mm-wrap">
      {stage === 'remove' && <p className="mm-prompt">Mill! Tap one of their glowing pieces to take it.</p>}
      <svg className="mm-board" viewBox={`0 0 ${size} ${size}`} role="grid" aria-label="Nine Men's Morris board">
        <rect x={6} y={6} width={size - 12} height={size - 12} rx={22} className="mm-bg" />
        {lines.map(([a, b]) => (
          <line key={`${a}-${b}`} x1={xy(a).x} y1={xy(a).y} x2={xy(b).x} y2={xy(b).y} className="mm-line" />
        ))}
        {state.points.map((owner, p) => {
          const { x, y } = xy(p);
          const prof = owner === null ? undefined : profiles[owner];
          const can = choosable.has(p);
          const slide =
            last && last.to === p && last.from !== null
              ? ({ '--dx': `${xy(last.from).x - x}px`, '--dy': `${xy(last.from).y - y}px` } as CSSProperties)
              : undefined;
          return (
            <g
              key={p}
              className={`mm-point ${can ? 'can' : ''} ${stage === 'remove' && can ? 'victim' : ''} ${p === from || p === to ? 'sel' : ''} ${hint.includes(p) ? 'hint' : ''}`}
              onClick={() => tap(p)}
              role="button"
              tabIndex={can ? 0 : -1}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && tap(p)}
              aria-label={`Point ${p + 1}${prof ? `, ${prof.name}` : ', empty'}`}
            >
              <circle cx={x} cy={y} r={22} className="mm-hit" />
              <circle cx={x} cy={y} r={7} className="mm-dot" />
              {last?.remove === p && <circle cx={x} cy={y} r={17} className="mm-ghost" />}
              {prof && (
                <g style={slide} className={`mm-piece ${slide ? 'slide' : last?.to === p ? 'pop' : ''}`}>
                  <circle cx={x} cy={y} r={18} style={{ fill: colourHex(prof.colour) }} className="mm-disc" />
                  <circle cx={x} cy={y} r={11} className="mm-inner" />
                </g>
              )}
              {can && !prof && <circle cx={x} cy={y} r={11} className="mm-target" />}
            </g>
          );
        })}
      </svg>
      <div className="mm-hands">
        {profiles.map((p, i) => (
          <div key={i} className="mm-hand" style={{ '--seat': colourHex(p.colour) } as CSSProperties}>
            <span className="mm-hand-name">{p.name}</span>
            <span className="mm-hand-pieces" aria-label={`${state.inHand[i]} pieces in hand`}>
              {Array.from({ length: state.inHand[i]! }, (_, k) => (
                <span key={k} className="mm-hand-piece" />
              ))}
              {state.inHand[i] === 0 && <span className="mm-hand-empty">all placed</span>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

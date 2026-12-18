import { useEffect, useId, useMemo, useState } from 'react';
import type { GameEvent } from '../../engine/types';
import type { SeatController } from '../../engine/session';
import { ResultPanel, TurnTimer, seatStyle } from '../../ui/GameChrome';
import { Icon } from '../../ui/Icon';
import type { PlayerProfile } from '../../ui/players';
import type { SoundName } from '../../ui/sound';
import { useGame, type OnlineHandle } from '../../online/useGame';
import { HIDDEN, MAX_MISSES, hangmanRules, pattern } from './rules';

export function soundFor(e: GameEvent): SoundName | null {
  switch (e.kind) {
    case 'hit':
      return 'capture';
    case 'solved':
      return 'good';
    case 'miss':
    case 'wrong':
      return 'timeout';
    case 'win':
      return 'win';
    default:
      return null;
  }
}

const ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

/**
 * A bunch of six balloons tied together at the bottom. Each miss pops one: it
 * bursts, then leaves a scrap of rubber on a limp string.
 */
const BALLOONS: { x: number; y: number; color: string }[] = [
  { x: 40, y: 36, color: '#e05a47' },
  { x: 62, y: 26, color: '#f7c948' },
  { x: 84, y: 38, color: '#2bb6a3' },
  { x: 30, y: 66, color: '#7c5cff' },
  { x: 58, y: 58, color: '#ff8a3d' },
  { x: 88, y: 68, color: '#3b82f6' },
];
const TIE = { x: 60, y: 132 };
/** A balloon body: round on top, narrowing a little to the knot. */
const body = (x: number, y: number) =>
  `M${x} ${y - 16} C${x + 12.5} ${y - 16} ${x + 13.5} ${y + 4} ${x} ${y + 15} C${x - 13.5} ${y + 4} ${x - 12.5} ${y - 16} ${x} ${y - 16} Z`;

function Balloons({ misses }: { misses: number }) {
  const id = useId().replace(/:/g, '');
  const left = MAX_MISSES - Math.min(misses, MAX_MISSES);
  return (
    <svg className="hm-balloons" viewBox="0 0 120 140" aria-label={`${left} of ${MAX_MISSES} balloons left`} role="img">
      <defs>
        {BALLOONS.map((b, i) => (
          <radialGradient key={i} id={`${id}g${i}`} cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#fff" stopOpacity=".55" />
            <stop offset="35%" stopColor={b.color} />
            <stop offset="100%" stopColor={b.color} stopOpacity=".78" />
          </radialGradient>
        ))}
      </defs>
      {BALLOONS.map(({ x, y, color }, i) => {
        const popped = i >= left;
        const knot = y + 15;
        if (popped) {
          return (
            <g key={i} className="popped">
              <path className="string limp" d={`M${x} ${knot + 10} Q${x + (i % 2 ? 6 : -6)} ${(knot + TIE.y) / 2 + 8} ${TIE.x} ${TIE.y}`} />
              <path className="scrap" fill={color} d={`M${x - 4} ${knot + 3} q2 -4 4 -1 q2 -4 4 1 l-2 7 h-4 Z`} />
              <g className="burst" stroke={color}>
                {Array.from({ length: 8 }, (_, k) => {
                  const a = (k * Math.PI) / 4;
                  return <line key={k} x1={x + Math.cos(a) * 9} y1={y + Math.sin(a) * 9} x2={x + Math.cos(a) * 17} y2={y + Math.sin(a) * 17} />;
                })}
              </g>
            </g>
          );
        }
        return (
          <g key={i} className="balloon" style={{ animationDelay: `${-i * 0.7}s` }}>
            <path className="string" d={`M${x} ${knot + 3} Q${(x + TIE.x) / 2 + (i % 2 ? 5 : -5)} ${(knot + TIE.y) / 2} ${TIE.x} ${TIE.y}`} />
            <path d={body(x, y)} fill={`url(#${id}g${i})`} />
            <path d={`M${x - 2.5} ${knot + 3} L${x} ${knot - 0.5} L${x + 2.5} ${knot + 3} Z`} fill={color} />
            <path className="shine" d={`M${x - 7} ${y - 6} Q${x - 6} ${y - 12} ${x - 1} ${y - 13}`} />
          </g>
        );
      })}
      <path className="bow" d={`M${TIE.x} ${TIE.y} l-6 -3 v6 Z M${TIE.x} ${TIE.y} l6 -3 v6 Z`} />
    </svg>
  );
}

export function HangmanScreen({
  profiles,
  seats,
  timerOn,
  turnSeconds,
  onExit,
  online,
  rounds,
}: {
  profiles: PlayerProfile[];
  seats: SeatController[];
  timerOn: boolean;
  turnSeconds: number;
  onExit: () => void;
  online?: OnlineHandle;
  rounds: number;
}) {
  const config = useMemo(() => ({ seats, options: { rounds }, timerOn, turnSeconds, soundFor }), [seats, rounds, timerOn, turnSeconds]);
  const game = useGame(hangmanRules, config, false, online);
  const s = game.session.game;
  const over = game.session.status.kind !== 'playing';
  const names = profiles.map((p) => p.name);
  const mine = game.isHumanTurn && game.seat !== null;
  const shown = pattern(s);
  const [solving, setSolving] = useState(false);
  const [guess, setGuess] = useState('');
  useEffect(() => {
    setSolving(false);
    setGuess('');
  }, [s.turn, s.round]);

  const ev = game.session.lastEvents;
  const last = ev.find((e) => ['hit', 'miss', 'wrong', 'solved'].includes(e.kind));
  const lr = s.lastRound;
  const fresh = lr && lr.round === s.round - 1 && s.guessed.length === 0;
  const note = last
    ? last.kind === 'hit'
      ? `${names[last.seat as number]}: ${last.letter} ×${last.count}, go again!`
      : last.kind === 'miss'
        ? `${names[last.seat as number]}: no ${last.letter}.`
        : last.kind === 'wrong'
          ? `${names[last.seat as number]} guessed wrong.`
          : `${names[last.seat as number]} solved it! +${last.bonus}`
    : '';

  const call = (letter: string) => game.humanMove(game.seat!, { kind: 'letter', letter });
  const solve = () => {
    if (guess.trim()) game.humanMove(game.seat!, { kind: 'solve', word: guess });
  };

  return (
    <main className="play theme-hangman">
      <div className="play-bar">
        <button className="ghost" onClick={onExit}>
          ← Games
        </button>
        <h1>Balloon Pop</h1>
      </div>
      <ul className="dm-seats">
        {profiles.map((p, i) => (
          <li key={i} className={`dm-seat ${s.turn === i && !over ? 'active' : ''}`} style={seatStyle(p)}>
            <span className="seat-badge small">
              <Icon id={p.icon} size={18} />
            </span>
            <span className="dm-seat-text">
              <span className="chip-name">{p.name}</span>
              <span className="chip-sub">
                {s.scores[i]} {s.scores[i] === 1 ? 'point' : 'points'}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <TurnTimer remaining={game.remaining} total={turnSeconds * 1000} />
      <p className="turn-line" aria-live="polite">
        {over ? 'Game over' : mine ? `${names[game.seat!]}, call a letter or solve` : `${names[s.turn]}'s turn`}
      </p>
      <ResultPanel status={game.session.status} profiles={profiles} onAgain={game.restart} onExit={onExit}>
        <p className="result-sub">{profiles.map((p, i) => `${p.name} ${s.scores[i]}`).join(' · ')} points</p>
      </ResultPanel>
      {fresh && !over && (
        <p className="dm-handover">
          Word {lr.round} was {lr.word}. {lr.solver === null ? 'Every balloon popped.' : `${names[lr.solver]} finished it.`}
        </p>
      )}

      <section className="hm-stage">
        <Balloons misses={over ? Math.min(s.misses, MAX_MISSES) : s.misses} />
        <div className="hm-side">
          <p className="hm-cat">
            {s.category} · word {s.round} of {s.rounds}
          </p>
          <p className="hm-misses">
            {s.misses} of {MAX_MISSES} misses
          </p>
          {note && !fresh && <p className="hm-note">{note}</p>}
        </div>
      </section>

      <p className="hm-word" aria-label={`The word: ${shown.map((c) => (c === HIDDEN ? 'blank' : c)).join(' ')}`}>
        {(over ? [...s.word] : shown).map((c, i) => (
          <span key={i} className={c === HIDDEN ? 'blank' : ''}>
            {c === HIDDEN ? '' : c}
          </span>
        ))}
      </p>

      {!over && (
        <div className="hm-keys" aria-label="Letters">
          {ROWS.map((row) => (
            <div key={row} className="hm-row">
              {[...row].map((l) => {
                const called = s.guessed.includes(l);
                const hit = called && shown.includes(l);
                return (
                  <button key={l} className={`hm-key ${called ? (hit ? 'hit' : 'miss') : ''}`} disabled={!mine || called || solving} onClick={() => call(l)} aria-label={`Letter ${l}`}>
                    {l}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {mine && !over && (
        <div className="hm-solve">
          {solving ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                solve();
              }}
            >
              <input autoFocus value={guess} onChange={(e) => setGuess(e.target.value)} placeholder="Type the whole word" aria-label="Your guess" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={20} />
              <button className="primary" type="submit" disabled={!guess.trim()}>
                Solve
              </button>
              <button type="button" className="ghost" onClick={() => setSolving(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <button className="hm-solve-btn" onClick={() => setSolving(true)}>
              Solve the word
            </button>
          )}
        </div>
      )}
    </main>
  );
}

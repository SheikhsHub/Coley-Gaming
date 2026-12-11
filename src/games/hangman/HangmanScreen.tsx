import { useEffect, useMemo, useState } from 'react';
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
    case 'solved':
      return 'capture';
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

/** A bunch of six balloons on strings; each miss pops one, leaving a faint outline. */
const BALLOONS: [number, number][] = [
  [32, 24], [52, 16], [72, 24], [24, 46], [50, 40], [76, 46],
];
function Balloons({ misses }: { misses: number }) {
  return (
    <svg className="hm-balloons" viewBox="0 0 100 104" aria-label={`${MAX_MISSES - Math.min(misses, MAX_MISSES)} of ${MAX_MISSES} balloons left`} role="img">
      {BALLOONS.map(([x, y], i) => {
        const popped = i >= MAX_MISSES - misses;
        return (
          <g key={i} className={popped ? 'popped' : i % 2 ? 'b2' : 'b1'}>
            {!popped && <path className="string" d={`M${x} ${y + 12} Q${(x + 50) / 2 + (i % 2 ? 4 : -4)} ${(y + 96) / 2} 50 96`} />}
            <ellipse cx={x} cy={y} rx="9" ry="11" />
            {!popped && <path className="knot" d={`M${x - 2} ${y + 13} L${x} ${y + 10} L${x + 2} ${y + 13} Z`} />}
            {!popped && <ellipse className="shine" cx={x - 3} cy={y - 4} rx="2" ry="3.2" />}
          </g>
        );
      })}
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

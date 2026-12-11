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

/** The gallows: base, post and beam always; one body part per miss. */
function Gallows({ misses }: { misses: number }) {
  const parts = [
    <circle key="h" cx="70" cy="34" r="10" />,
    <line key="b" x1="70" y1="44" x2="70" y2="74" />,
    <line key="la" x1="70" y1="52" x2="58" y2="64" />,
    <line key="ra" x1="70" y1="52" x2="82" y2="64" />,
    <line key="ll" x1="70" y1="74" x2="60" y2="90" />,
    <line key="rl" x1="70" y1="74" x2="80" y2="90" />,
  ];
  return (
    <svg className="hm-gallows" viewBox="0 0 100 104" aria-label={`${misses} of ${MAX_MISSES} misses`} role="img">
      <g className="frame">
        <line x1="10" y1="100" x2="60" y2="100" />
        <line x1="25" y1="100" x2="25" y2="8" />
        <line x1="25" y1="8" x2="70" y2="8" />
        <line x1="70" y1="8" x2="70" y2="24" />
      </g>
      <g className="body">{parts.slice(0, misses)}</g>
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
        <h1>Hangman</h1>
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
          Word {lr.round} was {lr.word}. {lr.solver === null ? 'The gallows filled up.' : `${names[lr.solver]} finished it.`}
        </p>
      )}

      <section className="hm-stage">
        <Gallows misses={over ? Math.min(s.misses, MAX_MISSES) : s.misses} />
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

import type { AiLevel } from '../../engine/types';
import { OpponentPicker } from '../../ui/ComputerOptions';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { useState } from 'react';
import { defaultProfile } from '../../ui/players';
import { WarScreen } from '../../ui/screens';
import { WAR_LENGTHS, type WarLength } from '../war/rules';
import { HoldOrPlay } from './HoldOrPlay';
import type { HoldPlayers, HoldRounds } from './rules';

const WAR_SEATS = [{ kind: 'human' }, { kind: 'human' }] as const;
const WAR_PROFILES = [defaultProfile(0), defaultProfile(1)];
const warNames = { '15': '15 minutes', '30': '30 minutes', '60': '1 hour', full: 'Unlimited' };

export function WarPlaytest({ onExit, fromWar = false }: { onExit: () => void; fromWar?: boolean }) {
  const [players, setPlayers] = useState<2 | HoldPlayers>(fromWar ? 2 : 4);
  const [rounds, setRounds] = useState<HoldRounds>(10);
  const [length, setLength] = useState<WarLength>('15');
  const [level, setLevel] = useState<AiLevel | null>(null);
  const [playing, setPlaying] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const classic = players === 2;
  const gameName = classic ? 'I Declare War' : 'Hold or Play';

  if (playing) {
    return classic ? (
      <>
        <WarScreen profiles={WAR_PROFILES} seats={level ? [{ kind: 'human' }, { kind: 'computer', level: 'simple' }] : [...WAR_SEATS]} timerOn={false} turnSeconds={10} length={length}
          onExit={() => setConfirmLeave(true)} />
        {confirmLeave && (
          <ConfirmSheet
            title="Leave this match?"
            message="Your current game will end."
            confirmLabel="Leave match"
            cancelLabel="Stay"
            onConfirm={() => { setConfirmLeave(false); setPlaying(false); }}
            onCancel={() => setConfirmLeave(false)}
          />
        )}
      </>
    ) : <HoldOrPlay players={players} rounds={rounds} level={level} onExit={() => setPlaying(false)} />;
  }

  return (
    <main className="setup hp-page">
      <div className="setup-bar hp-topbar">
        <button className="re-back" aria-label="Back to games" onClick={onExit}>‹ Games</button>
        <span className="hp-mode-pill">{level ? 'Versus computer' : 'Pass & play · One device'}</span>
      </div>
      <section className="hp-panel hp-hero-panel">
        <div className="hp-hero-head">
          <span className={`hp-badge ${classic ? 'blush' : 'butter'}`}>
            {classic ? '2 players · Classic staged tie' : `${players} players · Secret hands`}
          </span>
          <h1>{gameName}</h1>
          <p className="hp-note">
            {classic
              ? 'Flip your top card. Highest card takes the pile, and ties deal three face down before the deciding flip.'
              : 'Choose a card in secret. Win the pile, then bank it or risk it on the next reveal. Most banked cards wins.'}
          </p>
        </div>
        <fieldset className="hp-options">
          <legend>How many are playing?</legend>
          <div className="hp-segment">
            {(fromWar ? [2, 3, 4] as const : [3, 4] as const).map((count) => (
              <button
                key={count}
                type="button"
                className="chip"
                aria-pressed={players === count}
                onClick={() => setPlayers(count)}
              >
                {count} players
              </button>
            ))}
          </div>
          {classic && <p className="hp-hint">Two players open classic I Declare War.</p>}
        </fieldset>
        <fieldset className="hp-options">
          <legend>{classic ? 'Game length' : 'Rounds'}</legend>
          <div className="hp-segment">
            {classic ? WAR_LENGTHS.map((option) => (
              <button
                key={option}
                type="button"
                className="chip"
                aria-pressed={length === option}
                onClick={() => setLength(option)}
              >
                {warNames[option]}
              </button>
            )) : ([10, 7] as const).map((option) => (
              <button
                key={option}
                type="button"
                className="chip"
                aria-pressed={rounds === option}
                onClick={() => setRounds(option)}
              >
                {option === 10 ? 'Standard · 10' : 'Quick · 7'}
              </button>
            ))}
          </div>
        </fieldset>
        <OpponentPicker level={classic && level ? 'simple' : level} onChange={setLevel} chanceOnly={classic} />
        <button className="primary hp-start-btn" onClick={() => setPlaying(true)}>
          Start {gameName}
        </button>
      </section>
      <details className="hp-panel hp-rules">
        <summary>How to play {gameName}</summary>
        {classic ? (
          <p>Each player flips from their own stack. When the top cards tie, three face-down cards are placed on the table and each tied player flips a deciding card. The winner collects the pile.</p>
        ) : (
          <div>
            <ol>
              <li><strong>Get ready.</strong> You each get 13 cards and one of them is a Joker. Pass the phone privately. Take up to 15 seconds to sort your hand or tap Ready.</li>
              <li><strong>Lock and reveal.</strong> Secretly choose one card each, then flip them together. Highest wins. Big Joker beats Little Joker, then Ace. Suits are equal.</li>
              <li><strong>Bank or press.</strong> Say you win four cards. Bank them to score four, or press them and the next winner takes both piles. You can press once per match.</li>
            </ol>
            <p>If the highest cards tie, the new cards carry over and a pressed pile returns to its owner. A final tied pile is unclaimed.</p>
            <p>In a three-player game the extra 13 cards stay face down.</p>
          </div>
        )}
      </details>
      <p className="hp-footnote">
        Pass and play on one device. {classic ? '' : 'Keep the screen tilted away during each private handoff.'}
      </p>
    </main>
  );
}

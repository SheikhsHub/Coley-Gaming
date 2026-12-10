import { useState, type JSX } from 'react';
import { turnSeconds, type GameInfo } from '../games/catalog';
import { UtttScreen } from '../games/uttt/UtttScreen';
import { UtttTutorial } from '../games/uttt/Tutorial';
import { CheckersScreen } from '../games/checkers/CheckersScreen';
import { CheckersTutorial } from '../games/checkers/Tutorial';
import type { Variant } from '../games/checkers/rules';
import { Lobby } from './Lobby';
import { Setup, type SetupResult } from './Setup';
import { isMuted, play, setMuted } from './sound';

type Screen =
  | { name: 'lobby' }
  | { name: 'setup'; game: GameInfo }
  | { name: 'tutorial'; game: GameInfo }
  | { name: 'play'; game: GameInfo; setup: SetupResult; round: number };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'lobby' });
  const [muted, setMutedState] = useState(isMuted);
  const toSetup = (game: GameInfo) => setScreen({ name: 'setup', game });
  const toLobby = () => setScreen({ name: 'lobby' });

  return (
    <>
      <button
        className="mute"
        aria-pressed={muted}
        aria-label={muted ? 'Sound off' : 'Sound on'}
        onClick={() => {
          setMuted(!muted);
          setMutedState(!muted);
          if (muted) play('move');
        }}
      >
        {muted ? '🔇' : '🔊'}
      </button>
      {screen.name === 'lobby' && <Lobby onPick={toSetup} />}
      {screen.name === 'setup' && (
        <Setup
          game={screen.game}
          onBack={toLobby}
          onStart={(setup) => setScreen({ name: 'play', game: screen.game, setup, round: Date.now() })}
          onTutorial={tutorialFor(screen.game) ? () => setScreen({ name: 'tutorial', game: screen.game }) : undefined}
        />
      )}
      {screen.name === 'tutorial' && tutorialFor(screen.game)?.(() => toSetup(screen.game))}
      {screen.name === 'play' && playFor(screen.game, screen.setup, () => toSetup(screen.game))}
    </>
  );
}

function tutorialFor(game: GameInfo): ((onDone: () => void) => JSX.Element) | null {
  switch (game.id) {
    case 'ultimate-ttt':
      return (onDone) => <UtttTutorial onDone={onDone} />;
    case 'checkers':
      return (onDone) => <CheckersTutorial onDone={onDone} />;
    default:
      return null;
  }
}

function playFor(game: GameInfo, setup: SetupResult, onExit: () => void) {
  const common = { profiles: setup.profiles, seats: setup.seats, timerOn: setup.timerOn, turnSeconds: turnSeconds(game), onExit };
  switch (game.id) {
    case 'ultimate-ttt':
      return <UtttScreen {...common} />;
    case 'checkers':
      return <CheckersScreen {...common} variant={(setup.variant ?? 'classic') as Variant} />;
    default:
      return null;
  }
}

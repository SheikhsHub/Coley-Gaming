import { useState, type JSX } from 'react';
import { turnSeconds, type GameInfo } from '../games/catalog';
import { UtttScreen } from '../games/uttt/UtttScreen';
import { UtttTutorial } from '../games/uttt/Tutorial';
import { CheckersScreen } from '../games/checkers/CheckersScreen';
import { CheckersTutorial } from '../games/checkers/Tutorial';
import type { Variant } from '../games/checkers/rules';
import { MorrisScreen } from '../games/morris/MorrisScreen';
import { MorrisTutorial } from '../games/morris/Tutorial';
import { GoScreen } from '../games/go/GoScreen';
import { GoTutorial } from '../games/go/Tutorial';
import type { BoardSize } from '../games/go/rules';
import { SketchScreen } from '../games/sketch/SketchScreen';
import { SketchTutorial } from '../games/sketch/Tutorial';
import { wordsFor } from '../games/sketch/words';
import { CorneredScreen } from '../games/cornered/CorneredScreen';
import { CorneredTutorial } from '../games/cornered/Tutorial';
import { defaultProfile } from './players';
import { Lobby } from './Lobby';
import { Setup, type SetupResult } from './Setup';
import { isMuted, play, setMuted } from './sound';

type Screen =
  | { name: 'lobby' }
  | { name: 'setup'; game: GameInfo }
  | { name: 'tutorial'; game: GameInfo }
  | { name: 'practice'; game: GameInfo }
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
      {screen.name === 'tutorial' &&
        tutorialFor(screen.game)?.(
          () => toSetup(screen.game),
          () => setScreen({ name: 'practice', game: screen.game }),
        )}
      {screen.name === 'practice' && practiceFor(screen.game, () => toSetup(screen.game))}
      {screen.name === 'play' && playFor(screen.game, screen.setup, () => toSetup(screen.game))}
    </>
  );
}

function tutorialFor(game: GameInfo): ((onDone: () => void, onPractice: () => void) => JSX.Element) | null {
  switch (game.id) {
    case 'ultimate-ttt':
      return (onDone) => <UtttTutorial onDone={onDone} />;
    case 'checkers':
      return (onDone) => <CheckersTutorial onDone={onDone} />;
    case 'morris':
      return (onDone, onPractice) => <MorrisTutorial onDone={onDone} onPractice={onPractice} />;
    case 'go':
      return (onDone, onPractice) => <GoTutorial onDone={onDone} onPractice={onPractice} />;
    case 'sketch':
      return (onDone) => <SketchTutorial onDone={onDone} />;
    case 'cornered':
      return (onDone, onPractice) => <CorneredTutorial onDone={onDone} onPractice={onPractice} />;
    default:
      return null;
  }
}

function playFor(game: GameInfo, setup: SetupResult, onExit: () => void) {
  const common = { profiles: setup.profiles, seats: setup.seats, timerOn: setup.timerOn, turnSeconds: turnSeconds(game), onExit };
  switch (game.id) {
    case 'ultimate-ttt':
      return <UtttScreen {...common} />;
    case 'morris':
      return <MorrisScreen {...common} />;
    case 'go':
      return <GoScreen {...common} size={Number(setup.variant ?? 9) as BoardSize} />;
    case 'cornered':
      return <CorneredScreen {...common} />;
    case 'sketch':
      return <SketchScreen profiles={setup.profiles} seats={setup.seats} timerOn={setup.timerOn} words={wordsFor(setup.variant ?? 'mix', setup.words)} onExit={onExit} />;
    case 'checkers':
      return <CheckersScreen {...common} variant={(setup.variant ?? 'classic') as Variant} />;
    default:
      return null;
  }
}

/** Guided practice: you against the Simple computer, with a coach and no timer. */
function practiceFor(game: GameInfo, onExit: () => void) {
  const profiles = [{ ...defaultProfile(0), name: 'You' }, { ...defaultProfile(1), name: 'Computer' }];
  const seats = [{ kind: 'human' as const }, { kind: 'computer' as const, level: 'simple' as const }];
  switch (game.id) {
    case 'morris':
      return <MorrisScreen profiles={profiles} seats={seats} timerOn={false} turnSeconds={turnSeconds(game)} onExit={onExit} coach />;
    case 'go':
      return <GoScreen profiles={profiles} seats={seats} timerOn={false} turnSeconds={turnSeconds(game)} size={9} onExit={onExit} coach />;
    case 'cornered':
      return <CorneredScreen profiles={profiles} seats={seats} timerOn={false} turnSeconds={turnSeconds(game)} onExit={onExit} coach />;
    default:
      return null;
  }
}

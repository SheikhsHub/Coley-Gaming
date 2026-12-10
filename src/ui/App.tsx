import { useState } from 'react';
import type { GameInfo } from '../games/catalog';
import { Lobby } from './Lobby';
import { Setup } from './Setup';
import { isMuted, play, setMuted } from './sound';

type Screen = { name: 'lobby' } | { name: 'setup'; game: GameInfo };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'lobby' });
  const [muted, setMutedState] = useState(isMuted);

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
      {screen.name === 'lobby' && <Lobby onPick={(game) => setScreen({ name: 'setup', game })} />}
      {screen.name === 'setup' && (
        <Setup game={screen.game} onBack={() => setScreen({ name: 'lobby' })} onStart={() => undefined} />
      )}
    </>
  );
}

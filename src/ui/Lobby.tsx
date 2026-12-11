import { GAMES, type GameInfo } from '../games/catalog';

export function Lobby({ onPick, onJoin, onStats }: { onPick: (game: GameInfo) => void; onJoin?: () => void; onStats?: () => void }) {
  const featured = GAMES.find((g) => g.featured)!;
  const rest = GAMES.filter((g) => !g.featured);
  return (
    <main className="lobby">
      <header className="lobby-head">
        <h1>Game Night</h1>
        <p>Pick a game. Play together on one screen, or create a room so family can join from their own phones. New to a game? Open it and tap How to play.</p>
        {onJoin && (
          <button className="secondary join-button" onClick={onJoin}>
            Join a room with a code
          </button>
        )}
        {onStats && (
          <button className="ghost join-button" onClick={onStats}>
            Player stats
          </button>
        )}
      </header>

      <button className={`game-card featured ${featured.theme}`} onClick={() => onPick(featured)}>
        <span className="suit" aria-hidden>♠</span>
        <span className="game-name">{featured.name}</span>
        <span className="game-tag">{featured.tagline}</span>
        <Players game={featured} />
        {!featured.ready && <span className="soon">Coming soon</span>}
      </button>

      <section className="game-grid" aria-label="More games">
        {rest.map((g) => (
          <button key={g.id} className={`game-card ${g.theme}`} onClick={() => onPick(g)}>
            <span className="game-name">{g.name}</span>
            <span className="game-tag">{g.tagline}</span>
            <Players game={g} />
            {!g.ready && <span className="soon">Coming soon</span>}
          </button>
        ))}
      </section>
    </main>
  );
}

function Players({ game }: { game: GameInfo }) {
  const text = game.minPlayers === game.maxPlayers ? `${game.minPlayers} players` : `${game.minPlayers}–${game.maxPlayers} players`;
  return <span className="game-players">{text}</span>;
}

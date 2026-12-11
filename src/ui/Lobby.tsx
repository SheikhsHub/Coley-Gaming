import { useState, type CSSProperties } from 'react';
import { CATEGORIES, GAMES, type GameCategory, type GameInfo } from '../games/catalog';

type Shelf = 'all' | GameCategory;

export function Lobby({ onPick, onJoin, onStats }: { onPick: (game: GameInfo) => void; onJoin?: () => void; onStats?: () => void }) {
  const [shelf, setShelf] = useState<Shelf>('all');
  const featured = GAMES.find((g) => g.featured)!;
  const showFeatured = shelf === 'all' || shelf === featured.category;
  const shelves = shelf === 'all' ? CATEGORIES : CATEGORIES.filter((c) => c.id === shelf);
  // Tiles count up across the page so they fan out in reading order.
  let n = 0;
  return (
    <main className="lobby">
      <header className="lobby-head">
        <h1>Game Night</h1>
        <p>Play together on one screen, or create a room so family can join from their own phones.</p>
        <div className="lobby-actions">
          {onJoin && (
            <button className="lobby-btn solid" onClick={onJoin}>
              Join a room
            </button>
          )}
          {onStats && (
            <button className="lobby-btn" onClick={onStats}>
              Player stats
            </button>
          )}
        </div>
      </header>

      <nav className="shelf-tabs" aria-label="Game categories">
        {[{ id: 'all' as Shelf, label: 'All games' }, ...CATEGORIES].map((c) => (
          <button key={c.id} className={`shelf-tab ${shelf === c.id ? 'on' : ''}`} aria-pressed={shelf === c.id} onClick={() => setShelf(c.id)}>
            {c.label}
            <span className="shelf-count">{c.id === 'all' ? GAMES.length : GAMES.filter((g) => g.category === c.id).length}</span>
          </button>
        ))}
      </nav>

      {/* The key re-mounts the tiles on every switch, so they fan out again. */}
      <div key={shelf} className="shelves">
        {showFeatured && (
          <button className={`tile featured ${featured.theme}`} style={{ '--i': n++ } as CSSProperties} onClick={() => onPick(featured)}>
            <span className="suit" aria-hidden>
              ♠
            </span>
            <span className="tile-kicker">Featured</span>
            <span className="tile-name">{featured.name}</span>
            <span className="tile-tag">{featured.tagline}</span>
            <Players game={featured} />
          </button>
        )}
        {shelves.map((c) => {
          const games = GAMES.filter((g) => g.category === c.id && !(g.featured && showFeatured));
          return (
            <section key={c.id} className="shelf" aria-labelledby={`shelf-${c.id}`}>
              <div className="shelf-head">
                <h2 id={`shelf-${c.id}`}>{c.label}</h2>
                <p>{c.blurb}</p>
              </div>
              <div className="tile-grid">
                {games.map((g) => (
                  <button key={g.id} className={`tile ${g.theme}`} style={{ '--i': n++ } as CSSProperties} onClick={() => onPick(g)}>
                    <span className="tile-dot" aria-hidden />
                    <span className="tile-name">{g.name}</span>
                    <span className="tile-tag">{g.tagline}</span>
                    <Players game={g} />
                    {!g.ready && <span className="soon">Coming soon</span>}
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}

function Players({ game }: { game: GameInfo }) {
  const text = game.minPlayers === game.maxPlayers ? `${game.minPlayers} players` : `${game.minPlayers}–${game.maxPlayers} players`;
  return <span className="tile-players">{text}</span>;
}

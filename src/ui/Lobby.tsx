import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CATEGORIES, VAULT_GAMES, activeShelves, gameById, isVaultEnabled, lobbyGames, lobbyGamesForShelf, type GameInfo, type LobbyShelfDef } from '../games/catalog';
import { TableArt } from '../games/settable/Dish';
import { BrandLockup } from './Logo';
import { DailyTableCard } from './DailyTableCard';
import type { DailyAnchorId } from './dailyProgress';
import { dailyNumber, dateKey, loadDaily, solvedToday, streakOf } from '../games/redherring/dailyCore';
import { playUi } from './sound';

type Shelf = 'all' | string;

const categoryLabel = (c: GameInfo['category']) => CATEGORIES.find((x) => x.id === c)!.label;
const norm = (t: string) => t.toLowerCase().replace(/[’']/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ');

/** Matches every word of the search against a game's name, tagline and category. */
export function searchGames(query: string, includeVault = false): readonly GameInfo[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const pool = lobbyGames(includeVault);
  if (!words.length) return pool;
  return pool.filter((g) => {
    const hay = norm(`${g.name} ${g.tagline} ${categoryLabel(g.category)}`);
    return words.every((w) => hay.includes(w));
  });
}

export function Lobby({
  onPick,
  onCreateRoom,
  onJoin,
  onStats,
  intro,
  onDailyRh,
  onLaunchDaily,
}: {
  intro?: boolean;
  onPick: (game: GameInfo, variant?: string) => void;
  onDailyRh?: () => void;
  onLaunchDaily?: (id: DailyAnchorId) => void;
  onCreateRoom?: () => void;
  onJoin?: () => void;
  onStats?: () => void;
}) {
  const [vaultOpen, setVaultOpen] = useState<boolean>(isVaultEnabled);
  const visibleGames = useMemo(() => lobbyGames(vaultOpen), [vaultOpen]);
  const shelves = useMemo(() => activeShelves(vaultOpen), [vaultOpen]);
  const [shelf, setShelf] = useState<Shelf>('all');
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchGames(query, vaultOpen), [query, vaultOpen]);
  const searching = query.trim().length > 0;
  const [daily] = useState(() => {
    const rec = loadDaily();
    return { solved: solvedToday(rec), streak: streakOf(rec, dateKey()), n: dailyNumber() };
  });
  const featured = visibleGames.find((g) => g.featured === 'lead')!;
  const doubleTake = visibleGames.find((g) => g.id === 'redherring')!;
  const chess = visibleGames.find((g) => g.id === 'chess');
  const [stack, setStack] = useState<LobbyShelfDef | null>(null);
  // The folder button that opened the stack gets focus back when it closes.
  const launcher = useRef<HTMLElement | null>(null);
  const closeStack = () => {
    setStack(null);
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    if (shelf !== 'all' && !shelves.some((s) => s.id === shelf)) setShelf('all');
  }, [shelf, shelves]);

  useEffect(() => {
    if (!stack) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [stack]);

  const launchDaily = (id: DailyAnchorId) => {
    if (onLaunchDaily) {
      onLaunchDaily(id);
      return;
    }
    if (id === 'redherring') {
      (onDailyRh ?? (() => onPick(doubleTake)))();
      return;
    }
    const g = gameById(id);
    if (g) onPick(g);
  };

  const [spinningName, setSpinningName] = useState<string | null>(null);
  const spinTimers = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      spinTimers.current.forEach((id) => window.clearTimeout(id));
      spinTimers.current = [];
    };
  }, []);

  const handleSurprise = () => {
    if (spinningName) return;
    const pool = (shelf === 'all' ? visibleGames : lobbyGamesForShelf(shelf, vaultOpen)).filter((g) => g.ready);
    if (!pool.length) return;
    const winner = pool[Math.floor(Math.random() * pool.length)]!;
    const steps = 5;
    spinTimers.current.forEach((id) => window.clearTimeout(id));
    spinTimers.current = [];
    for (let i = 0; i < steps; i++) {
      const sample = i === steps - 1 ? winner : pool[Math.floor(Math.random() * pool.length)]!;
      const tid = window.setTimeout(() => {
        setSpinningName(sample.name);
        playUi('tap');
      }, i * 85);
      spinTimers.current.push(tid);
    }
    const doneTid = window.setTimeout(() => {
      setSpinningName(null);
      onPick(winner);
    }, steps * 85 + 95);
    spinTimers.current.push(doneTid);
  };

  const activeShelfDef = shelves.find((s) => s.id === shelf);

  return (
    <main className="lobby">
      <header className="lobby-head">
        <h1 className="lobby-brand" aria-label="All Here">
          <BrandLockup height={44} intro={intro} />
        </h1>
        {(onCreateRoom || onJoin || onStats) && (
          <section className="lobby-hero" aria-labelledby="lobby-hero-title">
            <div className="lobby-hero-copy">
              <h2 id="lobby-hero-title" className="lobby-hero-title">Pull Up A Chair.</h2>
              <p className="lobby-hero-sub">One screen or every phone. No login.</p>
            </div>
            {onCreateRoom && (
              <button className="rf-create" onClick={onCreateRoom}>
                <span className="rf-create-label">
                  <svg aria-hidden viewBox="0 0 24 24" width="22" height="22">
                    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.2" />
                    <path d="M12 8v8M8 12h8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                  </svg>
                  Create a room
                </span>
                <svg className="rf-create-arrow" aria-hidden viewBox="0 0 24 24" width="20" height="20">
                  <path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            {(onJoin || onStats) && (
              <div className="rf-row">
                {onJoin && (
                  <button className="rf-join" onClick={onJoin}>
                    <svg aria-hidden viewBox="0 0 24 24" width="18" height="18">
                      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
                      <path d="M7 12h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    Join a room
                  </button>
                )}
                {onStats && (
                  <button className="rf-stats" onClick={onStats}>
                    <svg aria-hidden viewBox="0 0 24 24" width="18" height="18">
                      <path d="M6 18v-6M12 18V6M18 18v-9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                    </svg>
                    Player stats
                  </button>
                )}
              </div>
            )}
          </section>
        )}
        {!searching && shelf === 'all' && (
          <section className="home-top" aria-label="Tonight">
            <div className="home-top-pair">
              <button className={`tile featured ${featured.theme}`} onClick={() => onPick(featured)}>
                <img className="featured-photo" src="/covers/sketch.webp" alt="" fetchPriority="high" />
                <span className="tile-kicker">Featured tonight</span>
                <span className="tile-name">{featured.name}</span>
                <span className="tile-tag">{featured.tagline}</span>
                <span className="hero-card-foot">
                  <span className="daily-row-play" aria-hidden="true">Play</span>
                  <Players game={featured} />
                </span>
              </button>
              <div className="home-top-stack">
              <button className={`daily-row daily-row-rh ${daily.solved ? 'solved' : ''}`} onClick={() => launchDaily('redherring')}>
                <img className="rh-daily-photo" src="/covers/doubletake.webp" alt="" fetchPriority="high" />
                <span className="daily-row-text">
                  <span className="daily-row-label">Daily puzzle · #{daily.n}</span>
                  <strong className="daily-row-title">{doubleTake.name}</strong>
                  <span className="daily-row-sub">
                    {daily.solved && daily.streak > 0 ? `${daily.streak}-day streak` : 'Flip it. Match it. Spot the decoy.'}
                  </span>
                </span>
                <span className="daily-row-play" aria-hidden="true">
                  {daily.solved ? 'Solved' : 'Play'}
                </span>
              </button>
              {chess && (
                <button className="chess-press-tile" aria-label="Chess Press. Fast Pace Strategy. 2 players." onClick={() => onPick(chess, 'press')}>
                  <img className="chess-press-art" src="/covers/chess-press.webp" alt="" loading="lazy" />
                  <span className="chess-press-kicker">Fast Pace Strategy</span>
                  <span className="chess-press-text">
                    <strong className="chess-press-title">Chess Press</strong>
                    <span className="chess-press-sub">Strategy. Pressure. Repeat.</span>
                  </span>
                  <span className="daily-row-play" aria-hidden="true">Play</span>
                </button>
              )}
              </div>
            </div>
          </section>
        )}
      </header>

      <div className="lobby-search-row">
        <div className="lobby-search">
          <svg aria-hidden viewBox="0 0 24 24" width="18" height="18">
            <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input type="search" value={query} disabled={stack !== null} onChange={(e) => setQuery(e.target.value)} placeholder="Search games…" aria-label="Search games" autoComplete="off" />
          {searching && (
            <button className="search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
              ✕
            </button>
          )}
        </div>
        <button
          type="button"
          className={`lobby-surprise ${spinningName ? 'spinning' : ''}`}
          disabled={stack !== null || !!spinningName}
          onClick={handleSurprise}
          aria-label="Surprise me with a random game"
        >
          <svg className="lobby-surprise-icon" aria-hidden viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
          </svg>
          <span>{spinningName ?? 'Surprise Me'}</span>
        </button>
      </div>

      {!searching && (
        <nav className="shelf-tabs" aria-label="Game categories">
          {[{ id: 'all' as Shelf, label: 'See all' }, ...shelves].map((c) => (
            <button key={c.id} className={`shelf-tab ${shelf === c.id ? 'on' : ''}`} aria-pressed={shelf === c.id} onClick={() => setShelf(c.id)}>
              {c.label}
              <span className="shelf-count">{c.id === 'all' ? visibleGames.length : lobbyGamesForShelf(c.id, vaultOpen).length}</span>
            </button>
          ))}
        </nav>
      )}

      {searching ? (
        <section className="shelf" aria-live="polite">
          <div className="shelf-head">
            <h2>{results.length ? `${results.length} ${results.length === 1 ? 'game' : 'games'}` : 'Nothing yet'}</h2>
            <p>{results.length ? `for “${query.trim()}”` : 'Try a game name, or words like cards, trivia, drawing or mystery.'}</p>
          </div>
          <Covers games={results} vaultOpen={vaultOpen} onPick={onPick} />
        </section>
      ) : shelf === 'all' ? (
        <div className="shelves">
          <div className={`fans ${shelves.length <= 3 ? 'fans-flagship' : ''}`}>
            {shelves.map((c, i) => {
              const games = lobbyGamesForShelf(c.id, vaultOpen);
              const top = games.slice(0, 4);
              return (
                <button
                  key={c.id}
                  className={`fan shelf-${c.id}`}
                  style={{ '--i': i } as CSSProperties}
                  onClick={(e) => {
                    launcher.current = e.currentTarget;
                    playUi('folder');
                    setStack(c);
                  }}
                  aria-haspopup="dialog"
                  aria-label={`${c.label}: ${games.length} ${games.length === 1 ? 'game' : 'games'}`}
                >
                  <span className="fan-deck" aria-hidden>
                    {top.map((g, k) => (
                      <span key={g.id} className={`fan-cover ${g.theme}`} style={{ '--k': k, '--n': top.length } as CSSProperties}>
                        <span className="fan-mark">{markOf(g)}</span>
                        <span className="fan-name">{g.name}</span>
                        <Art game={g} />
                      </span>
                    ))}
                    <Folder shelf={c} className={`fan-folder ${c.folderTheme}`} />
                  </span>
                  <span className="fan-label">
                    <span className="fan-title">
                      <span className="fan-sym" aria-hidden>
                        {c.mark}
                      </span>
                      {c.label}
                    </span>
                    <span className="fan-count">
                      {games.length} {games.length === 1 ? 'game' : 'games'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : activeShelfDef ? (
        // The key re-mounts the covers on every switch, so they fan out again.
        <section key={activeShelfDef.id} className={`shelf shelf-${activeShelfDef.id}`} aria-labelledby="shelf-head">
          <div className="shelf-head">
            <h2 id="shelf-head">{activeShelfDef.label}</h2>
            <p>{activeShelfDef.blurb}</p>
          </div>
          <Covers games={lobbyGamesForShelf(activeShelfDef.id, vaultOpen)} shelf={activeShelfDef.id} onPick={onPick} />
        </section>
      ) : null}
      {!searching && shelf === 'all' && (
        <div className="home-daily-section">
          <DailyTableCard onCreateRoom={onCreateRoom} onLaunchDaily={launchDaily} />
        </div>
      )}
      {vaultOpen && (
        <aside className="vault-banner" aria-label="Vault mode active">
          <span>Vault unlocked · showing all {visibleGames.length} games ({VAULT_GAMES.length} archived)</span>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              try { localStorage.removeItem('allhere.vault'); } catch { /* ignore */ }
              setVaultOpen(false);
            }}
          >
            Hide vault
          </button>
        </aside>
      )}
      {stack && <FolderStack shelf={stack} vaultOpen={vaultOpen} onPick={onPick} onClose={closeStack} />}
    </main>
  );
}

function Folder({ shelf, className }: { shelf: LobbyShelfDef; className: string }) {
  return (
    <span className={`folder ${className}`} aria-hidden>
      <svg viewBox="0 0 120 92">
        <path className="folder-back" d="M6 16a8 8 0 0 1 8-8h30c3 0 5 1 7 3l7 7h48a8 8 0 0 1 8 8v8H6z" />
        <rect className="folder-front" x="2" y="26" width="116" height="64" rx="11" />
        <rect className="folder-shine" x="2" y="26" width="116" height="20" rx="11" />
      </svg>
      <span className="folder-mark">{shelf.mark}</span>
    </span>
  );
}

/**
 * A Dock-style stack: the games spring out of the folder. Up to five short
 * names fan out in an arc; otherwise they rise in a curving, labelled column.
 */
function FolderStack({ shelf, vaultOpen, onPick, onClose }: { shelf: LobbyShelfDef; vaultOpen: boolean; onPick: (g: GameInfo) => void; onClose: () => void }) {
  const c = shelf;
  const games = lobbyGamesForShelf(c.id, vaultOpen);
  // The arc suits up to five games; longer lists or very long titles read better in the labelled column.
  const arc = games.length <= 5 && games.every((g) => g.name.length <= 16);
  const first = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    // Escape closes; Tab and Shift+Tab stay inside the stack (it is a modal dialog).
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== 'Tab' || !dialog.current) return;
      const items = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled])')];
      if (!items.length) return;
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : at === -1 || at === items.length - 1 ? 0 : at + 1;
      e.preventDefault();
      items[next]!.focus({ preventScroll: true });
    };
    addEventListener('keydown', key);
    first.current?.focus({ preventScroll: true });
    return () => removeEventListener('keydown', key);
  }, []);
  const place = (i: number): CSSProperties => {
    if (!arc) return { '--x': `${Math.round(-14 * Math.sin(Math.min(i, 12) * 0.13))}px`, '--d': i } as CSSProperties;
    const t = games.length === 1 ? 0 : -1 + (2 * i) / (games.length - 1);
    const spread = games.length === 2 ? 24 : games.length === 3 ? 36 : 50;
    const a = (t * spread * Math.PI) / 180;
    const r = games.length === 1 ? 120 : 150;
    return { '--x': `${Math.round(r * Math.sin(a))}px`, '--y': `${Math.round(-r * Math.cos(a))}px`, '--rot': `${Math.round(t * 22)}deg`, '--d': i } as CSSProperties;
  };
  return (
    <div ref={dialog} className={`stack-backdrop shelf-${c.id}`} onClick={onClose} role="dialog" aria-modal="true" aria-label={`${c.label} games`}>
      <div className={`stack ${arc ? 'arc' : 'list'}`}>
        {arc ? (
          <div className="stack-arc">
            {games.map((g, i) => (
              <button key={g.id} ref={i === 0 ? first : undefined} className={`stack-item ${g.theme}`} style={place(i)} onClick={() => onPick(g)}>
                <span className="stack-cover">
                  <span className="fan-mark">{markOf(g)}</span>
                  <Art game={g} />
                </span>
                <span className="stack-pill">{g.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <ul className="stack-list">
            {games.map((g, i) => (
              <li key={g.id} style={place(i)}>
                <button ref={i === 0 ? first : undefined} className={`stack-row ${g.theme}`} onClick={() => onPick(g)}>
                  <span className="stack-pill">{g.name}</span>
                  <span className="stack-cover small">
                    <span className="fan-mark">{markOf(g)}</span>
                    <Art game={g} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button className="stack-folder" onClick={onClose} aria-label={`Close ${c.label}`}>
          <Folder shelf={c} className={c.folderTheme} />
          <span className="stack-folder-name">{c.label}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Illustrated game covers from the All Here Gemini Images collection.
 * It sits over the monogram, which shows through if the picture fails to load.
 */
function Art({ game }: { game: GameInfo }) {
  if (game.id === 'settable') return <TableArt />;
  if (game.id === 'redherring') return <img className="cover-art" src="/covers/doubletake-cover.webp" alt="" loading="lazy" decoding="async" onError={(e) => e.currentTarget.remove()} />;
  return <img className="cover-art" src={`/covers/${game.id}.webp`} alt="" loading="lazy" decoding="async" onError={(e) => e.currentTarget.remove()} />;
}

/** A monogram for a game cover: first letters of the first two words, or the first letter. */
function markOf(g: GameInfo): string {
  const symbols: Record<string, string> = { chess: '♞', holdem: '♣', 'hold-release': '♦', stash: '⚄', 'five-dice': '⚅', solitaire: '♠' };
  const symbol = symbols[g.id];
  if (symbol) return symbol;
  const all = g.name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const words = all.filter((w) => !['or', 'of', 'a', 'the', 'and', 'in', 'me'].includes(w.toLowerCase()));
  if (!words.length) words.push(...all);
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : words[0]![0]!).toUpperCase();
}

function Covers({ games, shelf, vaultOpen = false, onPick }: { games: readonly GameInfo[]; shelf?: string; vaultOpen?: boolean; onPick: (g: GameInfo) => void }) {
  const shelves = activeShelves(vaultOpen);
  return (
    <div className="tile-grid">
      {games.map((g, i) => {
        const shelfId = shelf ?? shelves.find((s) => s.categories.includes(g.category))?.id ?? g.category;
        return (
          <button key={g.id} className={`tile ${g.theme} shelf-${shelfId}`} style={{ '--i': i, '--r': `${((i % 3) - 1) * 9}deg` } as CSSProperties} onClick={() => onPick(g)}>
            <span className="tile-art" aria-hidden>
              <span className="tile-mark">{markOf(g)}</span>
              <Art game={g} />
            </span>
            <span className="tile-name">{g.name}</span>
            <span className="tile-tag">{g.tagline}</span>
            <Players game={g} />
            {!g.ready && <span className="soon">Coming soon</span>}
          </button>
        );
      })}
    </div>
  );
}

function Players({ game }: { game: GameInfo }) {
  const text = game.maxPlayers === 1 ? '1 player' : game.minPlayers === game.maxPlayers ? `${game.minPlayers} players` : `${game.minPlayers}–${game.maxPlayers} players`;
  return <span className="tile-players">{text}</span>;
}

/**
 * Saved player stats: lock in a name with a PIN, and the family stats table.
 * The room server keeps the records; this screen only shows them.
 */
import { useEffect, useState } from 'react';
import { Portal } from './Portal';
import { gameById } from '../games/catalog';
import { statsCall } from '../online/client';
import type { PlayerStats } from '../online/protocol';

export function LockInSheet({ name, theme, onLock, onClose }: { name: string; theme?: string; onLock: (pin: string) => Promise<string | null>; onClose: () => void }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = /^\d{4}$/.test(pin) && !busy;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <Portal theme={theme}>
    <div className="sheet-backdrop" onClick={onClose}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label="Save my stats" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Save my stats</h2>
          <button className="ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <form
          className="join-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!ready) return;
            setBusy(true);
            setError(await onLock(pin));
            setBusy(false);
          }}
        >
          <p>
            Lock in <strong>{name}</strong>. Your wins and losses are saved from this moment on, game after game.
          </p>
          <label>
            4-digit PIN
            <input
              className="code-input"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
            />
          </label>
          <p className="note">First time as {name}? Pick any 4 numbers and remember them. Already saved? Use the same PIN. On this phone you will not be asked again while you use the same name.</p>
          {error && <p className="warn">{error}</p>}
          <div className="actions">
            <button className="primary" type="submit" disabled={!ready}>
              {busy ? 'Locking in…' : 'Lock in my name'}
            </button>
          </div>
        </form>
      </section>
    </div>
    </Portal>
  );
}

const line = (w: number, l: number, d: number) => `${w}W · ${l}L${d ? ` · ${d}D` : ''}`;

export function StatsSheet({ theme, onClose }: { theme?: string; onClose: () => void }) {
  const [players, setPlayers] = useState<PlayerStats[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    let live = true;
    setError(null);
    setPlayers(null);
    void statsCall().then((r) => {
      if (!live) return;
      if (r.ok) setPlayers(r.players);
      else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [attempt]);
  return (
    <Portal theme={theme}>
    <div className="sheet-backdrop" onClick={onClose}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label="Player stats" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Player stats</h2>
          <button className="ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="note">Online room games by players who locked in their name. Most wins first.</p>
        {error && (
          <div className="stats-error">
            <p className="warn">{error}</p>
            <button type="button" className="secondary stats-retry" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}
        {!players && !error && <p className="note">Loading…</p>}
        {players && players.length === 0 && <p className="note">No saved games yet. Tap Save my stats in a room, then finish a game.</p>}
        {players && players.length > 0 && (
          <ol className="stats-list">
            {players.map((p, i) => (
              <li key={p.name}>
                <details>
                  <summary>
                    <span className="stats-rank">{i + 1}</span>
                    <span className="stats-name">{p.name}</span>
                    <span className="stats-line">{line(p.wins, p.losses, p.draws)}</span>
                  </summary>
                  <ul>
                    {Object.entries(p.games).map(([g, r]) => (
                      <li key={g}>
                        <span>{gameById(g)?.name ?? g}</span>
                        <span>{line(r.wins, r.losses, r.draws)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
    </Portal>
  );
}

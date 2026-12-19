import { useEffect, useState } from 'react';
import { Portal } from './Portal';
import type { RoomPause } from '../online/protocol';
import { pauseGameClock, resumeGameClock } from './gameClock';

export function formatPauseClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

export function PauseIcon() {
  return (
    <svg className="ah-pause-ico" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false">
      <rect x="3" y="2.5" width="3.6" height="11" rx="1.4" fill="currentColor" />
      <rect x="9.4" y="2.5" width="3.6" height="11" rx="1.4" fill="currentColor" />
    </svg>
  );
}

/**
 * Full-screen pause curtain for live human-to-human games.
 * Shows the pausing player's live 3-minute allotment countdown and warns that
 * letting it expire forfeits the match.
 */
export function PauseOverlay({
  paused,
  nowMs,
  canResume,
  busy = false,
  onResume,
}: {
  paused: RoomPause;
  nowMs: () => number;
  canResume: boolean;
  busy?: boolean;
  onResume: () => void;
}) {
  const [remaining, setRemaining] = useState(() => Math.max(0, paused.expiresAt - nowMs()));

  useEffect(() => {
    const update = () => setRemaining(Math.max(0, paused.expiresAt - nowMs()));
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [paused.expiresAt, nowMs]);

  const urgent = remaining <= 30_000;

  return (
    <Portal>
      <div className="ah-pause-backdrop" role="dialog" aria-modal="true" aria-label="Game paused">
        <section className="ah-pause-card">
          <span className="ah-pause-eyebrow">Live game paused</span>
          <h2>{paused.name} stepped away</h2>
          <div className={`ah-pause-clock${urgent ? ' is-urgent' : ''}`} aria-live="polite">
            {formatPauseClock(remaining)}
          </div>
          <p className="ah-pause-note">
            Each player gets a 3-minute pause allotment per match. If time runs out, <strong>{paused.name}</strong> forfeits the game.
          </p>
          {canResume ? (
            <button className="primary ah-pause-resume" disabled={busy} onClick={onResume}>
              {busy ? 'Resuming…' : 'Resume game'}
            </button>
          ) : (
            <p className="ah-pause-wait">Waiting for {paused.name} to return…</p>
          )}
        </section>
      </div>
    </Portal>
  );
}

/**
 * Compact live strip showing every human player's remaining 3-minute pause bank
 * so everyone at the table can see who still has pause time left.
 */
export function PauseBankStrip({
  entries,
  activeSeat,
}: {
  entries: { seat: number; name: string; remainingMs: number }[];
  activeSeat?: number | null;
}) {
  if (entries.length < 2) return null;
  // Pause banks are extra detail, not vital to play: folded away until tapped.
  return (
    <details className="ah-pause-strip">
      <summary className="ah-pause-strip-label">Pause time</summary>
      <ul className="ah-pause-strip-list" aria-label="Pause bank: time left for each player">
        {entries.map((e) => {
          const empty = e.remainingMs <= 0;
          const low = !empty && e.remainingMs <= 60_000;
          const isPaused = activeSeat === e.seat;
          return (
            <li
              key={e.seat}
              className={`ah-pause-pill${isPaused ? ' is-paused' : ''}${low ? ' is-low' : ''}${empty ? ' is-empty' : ''}`}
            >
              <span>{e.name}</span>
              <b>{formatPauseClock(e.remainingMs)}</b>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/**
 * 3-minute per-player pause allotment for local pass-and-play human-to-human games.
 * Tracks each human player's remaining bank; if a player's 3 minutes expire, they forfeit.
 */
export function LocalPauseBar({
  profiles,
  humanSeats,
  onRestart,
  onExit,
}: {
  profiles: { name: string }[];
  humanSeats: number[];
  onRestart: () => void;
  onExit: () => void;
}) {
  const [banks, setBanks] = useState<Record<number, number>>(() =>
    Object.fromEntries(humanSeats.map((s) => [s, 3 * 60 * 1000])),
  );
  const [picking, setPicking] = useState(false);
  const [paused, setPaused] = useState<RoomPause | null>(null);
  const [forfeitedSeat, setForfeitedSeat] = useState<number | null>(null);

  // Leaving or restarting while paused must not leave the game clock stopped.
  useEffect(() => () => resumeGameClock(), []);

  useEffect(() => {
    if (!paused) return;
    const id = window.setInterval(() => {
      if (Date.now() >= paused.expiresAt) {
        setBanks((b) => ({ ...b, [paused.seat]: 0 }));
        setForfeitedSeat(paused.seat);
        resumeGameClock();
        setPaused(null);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [paused]);

  if (humanSeats.length < 2) return null;

  const startPause = (seat: number) => {
    const left = banks[seat] ?? 0;
    if (left <= 0) return;
    const now = Date.now();
    setPicking(false);
    pauseGameClock(now);
    setPaused({
      seat,
      name: profiles[seat]?.name ?? `Player ${seat + 1}`,
      startedAt: now,
      expiresAt: now + left,
    });
  };

  const resume = () => {
    if (!paused) return;
    resumeGameClock();
    const elapsed = Math.max(0, Date.now() - paused.startedAt);
    setBanks((b) => ({ ...b, [paused.seat]: Math.max(0, (b[paused.seat] ?? 0) - elapsed) }));
    setPaused(null);
  };

  const winners = forfeitedSeat !== null
    ? humanSeats.filter((s) => s !== forfeitedSeat).map((s) => profiles[s]?.name ?? `Player ${s + 1}`)
    : [];

  const bankEntries = humanSeats.map((seat) => ({
    seat,
    name: profiles[seat]?.name ?? `Player ${seat + 1}`,
    remainingMs: banks[seat] ?? 0,
  }));

  return (
    <>
      {!paused && forfeitedSeat === null && (
        <div className="ah-pause-dock">
          <button type="button" className="ah-pause-btn" onClick={() => setPicking(true)}>
            <PauseIcon />
            <span>Pause</span>
          </button>
          <PauseBankStrip entries={bankEntries} />
        </div>
      )}
      {picking && (
        <Portal>
          <div className="ah-pause-backdrop" onClick={() => setPicking(false)}>
            <section className="ah-pause-card" role="dialog" aria-modal="true" aria-label="Pause game" onClick={(e) => e.stopPropagation()}>
              <span className="ah-pause-eyebrow">3-minute pause allotment</span>
              <h2>Who is stepping away?</h2>
              <p className="ah-pause-note">If a player’s 3-minute clock expires, they forfeit the match.</p>
              <div className="ah-pause-picks">
                {humanSeats.map((seat) => {
                  const left = banks[seat] ?? 0;
                  const nm = profiles[seat]?.name ?? `Player ${seat + 1}`;
                  return (
                    <button key={seat} type="button" className="secondary ah-pause-pick" disabled={left <= 0} onClick={() => startPause(seat)}>
                      <span>{nm}</span>
                      <strong>{formatPauseClock(left)}</strong>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="ghost" onClick={() => setPicking(false)}>
                Cancel
              </button>
            </section>
          </div>
        </Portal>
      )}
      {paused && (
        <PauseOverlay paused={paused} nowMs={() => Date.now()} canResume onResume={resume} />
      )}
      {forfeitedSeat !== null && (
        <Portal>
          <div className="ah-pause-backdrop" role="dialog" aria-modal="true" aria-label="Match forfeited">
            <section className="ah-pause-card">
              <span className="ah-pause-eyebrow">Pause expired · Forfeit</span>
              <h2>{winners.join(' & ')} {winners.length === 1 ? 'wins' : 'win'}!</h2>
              <p className="ah-pause-note">
                <strong>{profiles[forfeitedSeat]?.name ?? `Player ${forfeitedSeat + 1}`}</strong>’s 3-minute pause allotment expired and they forfeited the match.
              </p>
              <div className="ah-pause-forfeit-actions">
                <button type="button" className="primary" onClick={onRestart}>Play again</button>
                <button type="button" className="secondary" onClick={onExit}>Back to setup</button>
              </div>
            </section>
          </div>
        </Portal>
      )}
    </>
  );
}


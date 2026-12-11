/**
 * Online rooms: create a room from setup, join with a code or link, wait in
 * the room until the host starts, then play with this device as one seat.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { gameById, turnSeconds } from '../games/catalog';
import type { SeatController } from '../engine/session';
import { UtttScreen } from '../games/uttt/UtttScreen';
import { CheckersScreen } from '../games/checkers/CheckersScreen';
import { ImposterScreen } from '../games/imposter/ImposterScreen';
import { MysteryScreen } from '../games/mystery/MysteryScreen';
import { SketchRoomScreen } from '../games/sketch/SketchRoomScreen';
import type { Variant } from '../games/checkers/rules';
import { MorrisScreen } from '../games/morris/MorrisScreen';
import { GoScreen } from '../games/go/GoScreen';
import type { BoardSize } from '../games/go/rules';
import { CorneredScreen } from '../games/cornered/CorneredScreen';
import { SpadesScreen } from '../games/spades/SpadesScreen';
import { roomCall } from '../online/client';
import { CODE_RE, type RoomConfig, type SeatView } from '../online/protocol';
import { imposterOptions, mysteryOptions, spadesSettings } from '../online/registry';
import { seatControllers, useRoomView, type OnlineHandle } from '../online/useOnlineGame';
import { Icon } from './Icon';
import { colourHex } from './players';

const NAME_KEY = 'coley-gaming.name';

export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

function rememberName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* private mode: nothing to remember */
  }
}

const ROOM_KEY = 'coley-gaming.room';

/** The room this browser is in, so a reload or reopened tab goes straight back. */
export function savedRoom(): string | null {
  try {
    return localStorage.getItem(ROOM_KEY);
  } catch {
    return null;
  }
}

export function rememberRoom(code: string | null) {
  try {
    if (code) localStorage.setItem(ROOM_KEY, code);
    else localStorage.removeItem(ROOM_KEY);
  } catch {
    /* private mode */
  }
}

/** The link family members open to join. */
export function roomLink(code: string): string {
  return `${window.location.origin}/?room=${code}`;
}

/** Cleans a typed code: capitals, no spaces or dashes. */
export function normaliseCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Join screen: a code (pre-filled from a link) and the player's name. */
export function JoinRoom({
  code: given,
  resume = false,
  onJoined,
  onBack,
}: {
  code?: string;
  /** Rejoin automatically (a reload mid-game): the server gives back the same seat. */
  resume?: boolean;
  onJoined: (v: SeatView) => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState(given ?? '');
  const [name, setName] = useState(savedName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clean = normaliseCode(code);
  const ready = CODE_RE.test(clean) && name.trim().length > 0 && !busy;

  const join = async () => {
    setBusy(true);
    setError(null);
    rememberName(name.trim());
    const r = await roomCall({ action: 'join', code: clean, name: name.trim() || 'Player' });
    setBusy(false);
    if (r.ok) onJoined(r.view);
    else {
      if (resume) rememberRoom(null);
      setError(resume ? `Could not get back into room ${clean}: ${r.error}` : r.error);
    }
  };

  const tried = useRef(false);
  useEffect(() => {
    if (!resume || tried.current) return;
    tried.current = true;
    void join();
  });

  return (
    <main className="setup room">
      <div className="setup-bar">
        <button className="ghost" onClick={onBack}>
          ← Games
        </button>
        <h1>Join a room</h1>
      </div>
      <form
        className="join-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void join();
        }}
      >
        <label>
          Room code
          <input
            className="code-input"
            value={code}
            maxLength={7}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="ABCDE"
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <label>
          Your name
          <input value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
        </label>
        {error && <p className="warn">{error}</p>}
        <div className="actions">
          <button className="primary" type="submit" disabled={!ready}>
            {busy ? 'Joining…' : 'Join'}
          </button>
        </div>
      </form>
    </main>
  );
}

/** A created or joined room: the waiting room, then the game. */
export function RoomScreen({
  initial,
  onExit: leave,
  confirmLeave,
}: {
  initial: SeatView;
  onExit: () => void;
  confirmLeave?: (message: string, then: () => void) => () => void;
}) {
  useEffect(() => rememberRoom(initial.code), [initial.code]);
  const onExit = useCallback(() => {
    rememberRoom(null);
    leave();
  }, [leave]);
  const [started, setStarted] = useState<SeatView | null>(initial.phase === 'lobby' ? null : initial);
  const leaveGame = confirmLeave ? confirmLeave('Leave this room? You can rejoin with the same code.', onExit) : onExit;
  if (started) return <RoomGame view={started} onExit={leaveGame} />;
  return <WaitingRoom initial={initial} onStarted={setStarted} onExit={onExit} />;
}

function WaitingRoom({ initial, onStarted, onExit }: { initial: SeatView; onStarted: (v: SeatView) => void; onExit: () => void }) {
  const onView = useCallback((v: SeatView) => v.phase !== 'lobby' && onStarted(v), [onStarted]);
  const { view, live, accept } = useRoomView(initial.code, initial.seat, initial, onView);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const game = gameById(view.config.game);
  const me = view.members.find((m) => m.seat === view.seat);
  const iAmHost = me?.userId === view.host;
  const waitingFor = view.config.seats.filter((s) => s === 'remote').length - view.members.length;
  const link = roomLink(view.code);

  const share = async () => {
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    try {
      if (nav.share) {
        await nav.share({ title: `Join my ${game?.name ?? 'game'}`, text: `Room code ${view.code}`, url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the person closed the share sheet */
    }
  };

  const start = async () => {
    setError(null);
    const r = await roomCall({ action: 'start', code: view.code });
    if (r.ok) accept(r.view);
    else setError(r.error);
  };

  return (
    <main className={`setup room ${game?.theme ?? ''}`}>
      <div className="setup-bar">
        <button className="ghost" onClick={onExit}>
          ← Leave
        </button>
        <h1>{game?.name ?? 'Room'}</h1>
      </div>

      <section className="room-code" aria-label="Room code">
        <p>Room code</p>
        <strong>{view.code}</strong>
        <button className="secondary" onClick={() => void share()}>
          {copied ? 'Link copied' : 'Share link'}
        </button>
        <span className={`live ${live ? 'on' : ''}`}>{live ? 'Connected' : 'Connecting…'}</span>
      </section>

      <ol className="seats">
        {view.config.profiles.map((p, i) => {
          const kind = view.config.seats[i];
          const member = view.members.find((m) => m.seat === i);
          const who =
            kind === 'remote'
              ? member
                ? `${member.name}${i === view.seat ? ' (you)' : ''}${member.userId === view.host ? ' · host' : ''}`
                : 'Waiting to join…'
              : `Computer · ${kind === 'simple' ? 'Simple' : 'Challenging'}`;
          return (
            <li key={i} className={`seat room-seat ${kind === 'remote' && !member ? 'empty' : ''}`} style={{ '--seat': colourHex(p.colour) } as CSSProperties}>
              <div className="seat-head">
                <span className="seat-badge">
                  <Icon id={p.icon} title={p.name} />
                </span>
                <span className="room-who">{who}</span>
              </div>
            </li>
          );
        })}
      </ol>

      {error && <p className="warn">{error}</p>}
      <div className="actions">
        {iAmHost ? (
          <button className="primary" disabled={waitingFor > 0} onClick={() => void start()}>
            {waitingFor > 0 ? `Waiting for ${waitingFor} more` : 'Start game'}
          </button>
        ) : (
          <p className="note">Waiting for the host to start the game.</p>
        )}
      </div>
    </main>
  );
}

function RoomGame({ view, onExit }: { view: SeatView; onExit: () => void }) {
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const onError = useCallback((text: string) => {
    const key = Date.now();
    setToast({ text, key });
    setTimeout(() => setToast((t) => (t?.key === key ? null : t)), 4000);
  }, []);
  const [online] = useState(() => ({ code: view.code, mySeat: view.seat, initial: view, onError }));
  return (
    <>
      <GameFor view={view} online={online} onExit={onExit} />
      {toast && (
        <p className="room-toast" role="alert">
          {toast.text}
        </p>
      )}
    </>
  );
}

function GameFor({ view, online, onExit }: { view: SeatView; online: OnlineHandle; onExit: () => void }) {
  const info = gameById(view.config.game);
  const config = view.config;
  const common = {
    profiles: config.profiles,
    seats: seatControllers(config),
    timerOn: config.timerOn,
    turnSeconds: info ? turnSeconds(info) : 15,
    onExit,
    online,
  };
  switch (config.game) {
    case 'ultimate-ttt':
      return <UtttScreen {...common} />;
    case 'morris':
      return <MorrisScreen {...common} />;
    case 'go':
      return <GoScreen {...common} size={Number(config.variant ?? 9) as BoardSize} />;
    case 'cornered':
      return <CorneredScreen {...common} />;
    case 'spades':
      return <SpadesScreen {...common} settings={spadesSettings(config.settings)} />;
    case 'checkers':
      return <CheckersScreen {...common} variant={(config.variant === 'modern' ? 'modern' : 'classic') as Variant} />;
    case 'imposter':
      return <ImposterScreen {...common} options={imposterOptions(config.variant, config.settings)} />;
    case 'mystery':
      return <MysteryScreen {...common} options={mysteryOptions(config.variant, config.profiles.map((p) => p.name))} />;
    case 'sketch':
      return <SketchRoomScreen profiles={config.profiles} seats={common.seats} timerOn={config.timerOn} variant={config.variant} online={online} onExit={onExit} />;
  }
}

/** Setup choices as a room: people become seats others join. */
export function roomConfig(
  game: RoomConfig['game'],
  setup: { profiles: RoomConfig['profiles']; seats: SeatController[]; timerOn: boolean; variant?: string; settings?: Record<string, string> },
): RoomConfig {
  return {
    game,
    profiles: setup.profiles,
    seats: setup.seats.map((s) => (s.kind === 'human' ? 'remote' : s.level)),
    timerOn: setup.timerOn,
    variant: setup.variant,
    settings: setup.settings,
  };
}

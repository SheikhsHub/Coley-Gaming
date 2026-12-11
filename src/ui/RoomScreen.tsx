/**
 * Online rooms: create a room from setup, join with a code or link, wait in
 * the room until the host starts, then play with this device as one seat.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Portal } from './Portal';
import { GAMES, gameById, turnSeconds, variantsFor, type GameInfo } from '../games/catalog';
import type { SeatController } from '../engine/session';
import { UtttScreen } from '../games/uttt/UtttScreen';
import { CheckersScreen } from '../games/checkers/CheckersScreen';
import { ImposterScreen } from '../games/imposter/ImposterScreen';
import { MysteryScreen } from '../games/mystery/MysteryScreen';
import { SketchRoomScreen } from '../games/sketch/SketchRoomScreen';
import type { Variant } from '../games/checkers/rules';
import { MorrisScreen } from '../games/morris/MorrisScreen';
import { LudiScreen } from '../games/ludi/LudiScreen';
import { DominoScreen } from '../games/dominoes/DominoScreen';
import { HangmanScreen } from '../games/hangman/HangmanScreen';
import { FactFibScreen } from '../games/factfib/FactFibScreen';
import { TimelineScreen } from '../games/timeline/TimelineScreen';
import { BluffScreen } from '../games/bluff/BluffScreen';
import { FeudScreen } from '../games/feud/FeudScreen';
import { AuctionScreen } from '../games/auction/AuctionScreen';
import { HiddenLinkScreen } from '../games/hiddenlink/HiddenLinkScreen';
import { BidProveScreen } from '../games/bidprove/BidProveScreen';
import { RiddleScreen } from '../games/riddles/RiddleScreen';
import { ClockClashScreen } from '../games/clockclash/ClockClashScreen';
import { PixelScreen } from '../games/pixel/PixelScreen';
import { TugScreen } from '../games/tug/TugScreen';
import { TimeCapsuleScreen } from '../games/timecapsule/TimeCapsuleScreen';
import { BingoScreen } from '../games/bingo/BingoScreen';
import { bingoDaub, auctionLevel, auctionLots, auctionPack, feudEra, feudLevel, feudRounds, bluffLevel, bluffRounds, bidRounds, bingoPattern, linkPuzzles, timelineTurns, capsuleEra, capsuleEvents, riddleCount, riddleLevel, dominoTarget, factFibCards, hangmanRounds, clockRounds, clockBank, clockPack, pixelCount, pixelCat, tugLimit, tugLevel, tugKinds } from '../online/registry';
import { WarScreen } from '../games/war/WarScreen';
import { warLength } from '../games/war/rules';
import { TttScreen } from '../games/ttt/TttScreen';
import { FourScreen } from '../games/four/FourScreen';
import { GoFishScreen } from '../games/gofish/GoFishScreen';
import { GoScreen } from '../games/go/GoScreen';
import type { BoardSize } from '../games/go/rules';
import { CorneredScreen } from '../games/cornered/CorneredScreen';
import { SpadesScreen } from '../games/spades/SpadesScreen';
import { roomCall } from '../online/client';
import { LockInSheet, StatsSheet } from './Stats';
import { CODE_RE, type RoomConfig, type SeatView } from '../online/protocol';
import { imposterOptions, isOnlineGame, mysteryOptions, spadesSettings } from '../online/registry';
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
        <p className="note">Want your wins and losses saved? Once you are in the room, tap Save my stats to lock in your name. Your stats start from that moment.</p>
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

/**
 * A created or joined room. The room outlives each game: from a game anyone
 * can take everyone back to the room lobby, pick another game, and start it.
 */
export function RoomScreen({
  initial,
  onExit: leave,
  onGame,
}: {
  initial: SeatView;
  onExit: () => void;
  /** Tells the app which game the room is on (for the rules button). */
  onGame?: (game: string) => void;
}) {
  useEffect(() => rememberRoom(initial.code), [initial.code]);
  const onExit = useCallback(() => {
    rememberRoom(null);
    leave();
  }, [leave]);
  // The view this screen was last switched by: a game start, a return to the lobby, or a new seat.
  const [current, setCurrent] = useState<SeatView>(initial);
  const [game, setGame] = useState(initial.config.game);
  useEffect(() => onGame?.(game), [game, onGame]);
  const onLobbyView = useCallback(
    (v: SeatView) => {
      setGame(v.config.game);
      if (v.phase !== 'lobby' || v.seat !== current.seat) setCurrent(v);
    },
    [current.seat],
  );
  if (current.phase !== 'lobby') return <RoomGame key={`game-${current.version}`} view={current} onLobby={setCurrent} onExit={onExit} />;
  return <WaitingRoom key={`lobby-${current.seat}`} initial={current} onView={onLobbyView} onExit={onExit} />;
}

function WaitingRoom({ initial, onView, onExit }: { initial: SeatView; onView: (v: SeatView) => void; onExit: () => void }) {
  const { view, live, accept } = useRoomView(initial.code, initial.seat, initial, onView);
  const [picking, setPicking] = useState(false);
  const [locking, setLocking] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const game = gameById(view.config.game);
  const me = view.members.find((m) => m.seat === view.seat);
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

      <section className="room-game" aria-label="Game">
        <p>
          Playing next: <strong>{game?.name ?? view.config.game}</strong>
          {variantLabel(game, view.config.variant) && <span> · {variantLabel(game, view.config.variant)}</span>}
        </p>
        <button className="secondary" onClick={() => setPicking(true)}>
          Pick another game
        </button>
      </section>

      <ol className="seats">
        {view.config.profiles.map((p, i) => {
          const kind = view.config.seats[i];
          const member = view.members.find((m) => m.seat === i);
          const who =
            kind === 'remote'
              ? member
                ? `${member.name}${i === view.seat ? ' (you)' : ''}${member.userId === view.host ? ' · host' : ''}${member.stats ? ' · stats saved' : ''}`
                : 'Waiting to join…'
              : `Computer · ${kind === 'simple' ? 'Simple' : 'Challenging'}`;
          return (
            <li key={i} className={`seat room-seat ${kind === 'remote' && !member ? 'empty' : ''}`} style={{ '--seat': colourHex(p.colour) } as CSSProperties}>
              <div className="seat-head">
                <span className="seat-badge">
                  <Icon id={p.icon} title={p.name} />
                </span>
                <span className="room-who">{who}</span>
                {i === view.seat && member && !member.stats && (
                  <button className="secondary small" onClick={() => setLocking(true)}>
                    Save my stats
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {notice && <p className="note good">{notice}</p>}
      {error && <p className="warn">{error}</p>}
      <div className="actions">
        <button className="secondary" onClick={() => setShowStats(true)}>
          Stats
        </button>
        <button className="primary" disabled={waitingFor > 0} onClick={() => void start()}>
          {waitingFor > 0 ? `Waiting for ${waitingFor} more` : 'Start game'}
        </button>
      </div>
      <p className="note">Anyone in the room can pick the game or start it. New people can join with the code while you are here.</p>
      {locking && me && (
        <LockInSheet
          theme={game?.theme}
          name={me.name}
          onClose={() => setLocking(false)}
          onLock={async (pin) => {
            const r = await roomCall({ action: 'lockin', code: view.code, pin });
            if (!r.ok) return r.error;
            accept(r.view);
            setNotice(r.notice ?? null);
            setLocking(false);
            return null;
          }}
        />
      )}
      {showStats && <StatsSheet theme={game?.theme} onClose={() => setShowStats(false)} />}
      {picking && (
        <GamePicker
          people={view.members.length}
          current={view.config}
          onClose={() => setPicking(false)}
          onPick={async (config) => {
            const r = await roomCall({ action: 'switch', code: view.code, config });
            if (!r.ok) return r.error;
            accept(r.view);
            setPicking(false);
            return null;
          }}
        />
      )}
    </main>
  );
}

function variantLabel(game: GameInfo | undefined, variant: string | undefined): string | null {
  return game?.variants?.find((v) => v.id === variant)?.label ?? null;
}

/** Games this many people can play together online (computers fill missing seats where allowed). */
function roomGames(people: number): GameInfo[] {
  return GAMES.filter((g) => g.ready && !g.hidden && isOnlineGame(g.id) && people <= g.maxPlayers && (!g.humansOnly || people >= g.minPlayers));
}

function GamePicker({
  people,
  current,
  onPick,
  onClose,
}: {
  people: number;
  current: RoomConfig;
  onPick: (config: { game: RoomConfig['game']; variant?: string; settings?: Record<string, string> }) => Promise<string | null>;
  onClose: () => void;
}) {
  const games = roomGames(people);
  const [id, setId] = useState<string>(games.some((g) => g.id === current.game) ? current.game : (games[0]?.id ?? ''));
  const game = games.find((g) => g.id === id);
  const variants = (game ? variantsFor(game, Math.max(people, game.minPlayers)) : []).filter((v) => v.id !== game?.wordsInputVariant);
  const [variant, setVariant] = useState<string | undefined>(id === current.game ? current.variant : undefined);
  const [settings, setSettings] = useState<Record<string, string>>(id === current.game ? (current.settings ?? {}) : {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosenVariant = variants.some((v) => v.id === variant) ? variant : variants[0]?.id;
  const filled = game ? Math.max(0, game.minPlayers - people) : 0;

  return (
    <Portal theme={game?.theme}>
    <div className="sheet-backdrop" onClick={onClose}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label="Pick a game" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Pick a game</h2>
          <button className="ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="note">
          {people} {people === 1 ? 'person' : 'people'} in the room. Games that fit are shown.
        </p>
        <div className="chips room-pick">
          {games.map((g) => (
            <button
              key={g.id}
              className={`chip wide ${g.id === id ? 'on' : ''}`}
              aria-pressed={g.id === id}
              onClick={() => {
                setId(g.id);
                setVariant(undefined);
                setSettings({});
                setError(null);
              }}
            >
              {g.name}
            </button>
          ))}
        </div>
        {game && (
          <>
            <p className="note">{game.tagline}</p>
            {variants.length > 0 && (
              <div className="sheet-section">
                <h3>Version</h3>
                <div className="chips">
                  {variants.map((v) => (
                    <button key={v.id} className={`chip wide ${v.id === chosenVariant ? 'on' : ''}`} aria-pressed={v.id === chosenVariant} onClick={() => setVariant(v.id)}>
                      {v.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {(game.settings ?? []).map((st) => {
              const value = settings[st.id] ?? st.options[0]!.id;
              return (
                <div className="sheet-section" key={st.id}>
                  <h3>{st.label}</h3>
                  <div className="chips">
                    {st.options.map((o) => (
                      <button key={o.id} className={`chip wide ${o.id === value ? 'on' : ''}`} aria-pressed={o.id === value} onClick={() => setSettings({ ...settings, [st.id]: o.id })}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {filled > 0 && <p className="note">Needs {game.minPlayers} players: {filled === 1 ? 'a computer takes' : `${filled} computers take`} the empty {filled === 1 ? 'seat' : 'seats'} until someone joins.</p>}
          </>
        )}
        {error && <p className="warn">{error}</p>}
        <div className="actions">
          <button
            className="primary"
            disabled={!game || busy}
            onClick={async () => {
              if (!game || !isOnlineGame(game.id)) return;
              setBusy(true);
              const err = await onPick({ game: game.id, variant: chosenVariant, settings });
              setBusy(false);
              setError(err);
            }}
          >
            {busy ? 'Choosing…' : `Choose ${game?.name ?? ''}`}
          </button>
        </div>
      </section>
    </div>
    </Portal>
  );
}

function RoomGame({ view, onLobby, onExit }: { view: SeatView; onLobby: (v: SeatView) => void; onExit: () => void }) {
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const onError = useCallback((text: string) => {
    const key = Date.now();
    setToast({ text, key });
    setTimeout(() => setToast((t) => (t?.key === key ? null : t)), 4000);
  }, []);
  const onView = useCallback((v: SeatView) => v.phase === 'lobby' && onLobby(v), [onLobby]);
  const [online] = useState(() => ({ code: view.code, mySeat: view.seat, initial: view, onError, onView }));
  const over = () => Boolean(document.querySelector('.result'));
  const backToLobby = async () => {
    setBusy(true);
    const r = await roomCall({ action: 'lobby', code: view.code });
    setBusy(false);
    if (r.ok) onLobby(r.view);
    else onError(r.error);
  };
  return (
    <>
      <GameFor view={view} online={online} onExit={() => setMenu(true)} />
      {menu && (
        <Portal theme={gameById(view.config.game)?.theme}>
        <div className="sheet-backdrop" onClick={() => setMenu(false)}>
          <section className="sheet room-menu" role="dialog" aria-modal="true" aria-label="Leave this game" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2>Room {view.code}</h2>
            </div>
            <button className="primary" disabled={busy} onClick={() => void backToLobby()}>
              Back to room lobby
            </button>
            <p className="note">{over() ? 'Everyone goes back to the room to pick the next game.' : 'Ends this game for everyone. You all stay in the room and can pick another game.'}</p>
            <button className="secondary" onClick={onExit}>
              Leave the room
            </button>
            <p className="note">Just you. You can rejoin with the code.</p>
            <button className="ghost" onClick={() => setMenu(false)}>
              Keep playing
            </button>
          </section>
        </div>
        </Portal>
      )}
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
    case 'four':
      return <FourScreen {...common} />;
    case 'ludi':
      return <LudiScreen {...common} />;
    case 'auction':
      return <AuctionScreen {...common} lots={auctionLots(config.settings?.lots)} pack={auctionPack(config.settings?.pack)} level={auctionLevel(config.settings?.level)} />;
    case 'feud':
      return <FeudScreen {...common} rounds={feudRounds(config.settings?.rounds)} era={feudEra(config.settings?.era)} level={feudLevel(config.settings?.level)} />;
    case 'bluff':
      return <BluffScreen {...common} rounds={bluffRounds(config.settings?.rounds)} level={bluffLevel(config.settings?.level)} />;
    case 'timeline':
      return <TimelineScreen {...common} turns={timelineTurns(config.settings?.turns)} era={capsuleEra(config.settings?.era)} />;
    case 'hiddenlink':
      return <HiddenLinkScreen {...common} puzzles={linkPuzzles(config.settings?.puzzles)} />;
    case 'bidprove':
      return <BidProveScreen {...common} rounds={bidRounds(config.settings?.rounds)} />;
    case 'tug':
      return <TugScreen {...common} limit={tugLimit(config.settings?.limit)} level={tugLevel(config.settings?.level)} kinds={tugKinds(config.settings?.kinds)} />;
    case 'pixel':
      return <PixelScreen {...common} pictures={pixelCount(config.settings?.pictures)} cat={pixelCat(config.settings?.cat)} />;
    case 'clockclash':
      return <ClockClashScreen {...common} rounds={clockRounds(config.settings?.rounds)} clock={clockBank(config.settings?.clock)} pack={clockPack(config.settings?.pack)} />;
    case 'riddles':
      return <RiddleScreen {...common} riddles={riddleCount(config.settings?.riddles)} level={riddleLevel(config.settings?.level)} />;
    case 'timecapsule':
      return <TimeCapsuleScreen {...common} events={capsuleEvents(config.settings?.events)} era={capsuleEra(config.settings?.era)} />;
    case 'factfib':
      return <FactFibScreen {...common} cards={factFibCards(config.settings?.cards)} />;
    case 'hangman':
      return <HangmanScreen {...common} rounds={hangmanRounds(config.settings?.rounds)} />;
    case 'bingo':
      return <BingoScreen {...common} pattern={bingoPattern(config.settings?.pattern)} daub={bingoDaub(config.settings?.daub)} />;
    case 'dominoes':
      return <DominoScreen {...common} target={dominoTarget(config.settings?.target)} partners={config.settings?.partners === 'on'} />;
    case 'war':
      return <WarScreen {...common} length={warLength(config.settings?.length)} />;
    case 'ttt':
      return <TttScreen {...common} variant={config.variant === 'modern' ? 'modern' : 'classic'} />;
    case 'gofish':
      return <GoFishScreen {...common} />;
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

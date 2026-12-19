/**
 * Online rooms: create a room from setup, join with a code or link, wait in
 * the room until the host starts, then play with this device as one seat.
 */
import { recentSketchWords } from '../games/sketch/recent';
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Portal } from './Portal';
import { CATEGORIES, gameById, isVaultEnabled, lobbyGames, modeHost, turnSeconds, variantsFor, type GameInfo } from '../games/catalog';
import type { SeatController } from '../engine/session';
import { checkersVariant } from '../games/checkers/rules';
import { fourVariant } from '../games/four/rules';
import { sketchPackId } from '../games/sketch/words';
import { DROPDOWN_THRESHOLD, OptionDropdown } from './OptionDropdown';
import { chessMinutes, chessMode } from '../games/options';
import { bingoDaub, bingoPattern, linkPuzzles, crossMode, crossPuzzle, redHerringLevel, riddleCount, riddleLevel, thinkCount, dominoTarget, hangmanRounds, clockRounds, clockBank, clockPack, tugLimit, tugLevel, tugKinds, isOnlineGame, imposterOptions, mysteryOptions, spadesSettings } from '../games/options';
import { warLength } from '../games/war/rules';
import type { BoardSize } from '../games/go/rules';
import { roomCall } from '../online/client';
import { LockInSheet, StatsSheet } from './Stats';
import { CODE_RE, OPEN_ROOM_MAX, PAUSE_BANK_MS, isOpenRoom, isTableSeat, type OnlineGameId, type RoomConfig, type SeatView } from '../online/protocol';
import { seatControllers, useRoomView, type OnlineHandle } from '../online/useOnlineGame';
import { DashRoomScreen, StashScreen, FiveDiceScreen, GameLoader, UtttScreen, CheckersScreen, ImposterScreen, MysteryScreen, SketchRoomScreen, MorrisScreen, LudiScreen, DominoScreen, HangmanScreen, LowBatteryRoomScreen, MemoryVaultRoomScreen, GrammarRoomScreen, HiddenLinkScreen, CrossWordsScreen, RedHerringTableScreen, RiddleScreen, ThinkScreen, ClockClashScreen, TugScreen, BingoScreen, WarScreen, TttScreen, FourScreen, ChessScreen, GoFishScreen, GoScreen, CorneredScreen, SpadesScreen } from './screens';
import { colourHex, defaultProfile } from './players';
import { Icon } from './Icon';
import type { AiLevel } from '../engine/types';
import { ComputerOptions, computerLabel } from './ComputerOptions';
import { BrandLockup, BrandMark, WaxSeal, rollCallHeads } from './Logo';
import { IdentityPicker, type Identity } from './IdentityPicker';
import { PauseBankStrip, PauseIcon, PauseOverlay, formatPauseClock } from './PauseOverlay';
import { RulesSheet } from './RulesSheet';
import { shareOrigin } from '../online/origin';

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
export function roomLink(code: string, hostName?: string): string {
  const host = hostName?.trim();
  const q = new URLSearchParams({ room: code });
  if (host) q.set('host', host);
  return `${shareOrigin()}/?${q.toString()}`;
}

/** The message a guest receives when the host shares the room: written like a short invitation letter. */
export function inviteLetter(hostName: string | undefined, gameName: string | undefined, code: string): string {
  const host = hostName?.trim();
  const occasion = gameName ? ` for a game of ${gameName}` : '';
  return [
    'You’re Invited ✉️',
    '',
    `${host ? `${host} requests` : 'You are warmly requested'} the pleasure of your company at the All Here table${occasion}.`,
    '',
    `Room code: ${code}`,
    'Pull Up A Chair: tap the link to take your seat.',
    '',
    host ? `With warm regards,\n${host}` : 'With warm regards,\nYour Host',
  ].join('\n');
}

/** Cleans a typed code: capitals, no spaces or dashes. */
export function normaliseCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * One screen to open a room or join one by code (lobby Create and Join both land here).
 * "Pass & play" is the existing one-screen mode: it returns to the game list, where
 * every game offers Play on this screen. Nothing here claims a room before it exists.
 */
export function RoomEntry({ code: given, hostName, prefillName, focusJoin = false, intro = false, dash = false, onCreated, onJoined, onBack }: { code?: string; hostName?: string; prefillName?: string; focusJoin?: boolean; intro?: boolean; dash?: boolean; onCreated: (v: SeatView) => void; onJoined: (v: SeatView) => void; onBack: () => void }) {
  const [name, setName] = useState(() => prefillName ?? savedName());
  const [mode, setMode] = useState<'phones' | 'pass'>('phones');
  const [code, setCode] = useState(given ?? '');
  const [busy, setBusy] = useState<'create' | 'join' | 'table' | null>(null);
  const [error, setError] = useState<{ where: 'create' | 'join'; text: string } | null>(null);
  const clean = normaliseCode(code).slice(0, 5);
  const named = name.trim().length > 0;
  const codeOk = CODE_RE.test(clean);
  const create = async () => {
    if (mode === 'pass') return onBack();
    setBusy('create');
    setError(null);
    rememberName(name.trim());
    const r = dash
      ? await roomCall({ action: 'create', name: name.trim(), config: {
          game: 'settable', seats: ['remote', 'remote'], profiles: [defaultProfile(0), defaultProfile(1)], timerOn: true,
        } })
      : await roomCall({ action: 'open', name: name.trim() });
    setBusy(null);
    if (r.ok) onCreated(r.view);
    else setError({ where: 'create', text: r.error });
  };
  const join = async (asTable = false) => {
    setBusy(asTable ? 'table' : 'join');
    setError(null);
    if (!asTable) rememberName(name.trim());
    const r = asTable ? await roomCall({ action: 'watch', code: clean, name: 'Table screen' }) : await roomCall({ action: 'join', code: clean, name: name.trim() || 'Player' });
    setBusy(null);
    if (r.ok) onJoined(r.view);
    else setError({ where: 'join', text: r.error });
  };
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  const joinFirst = Boolean(focusJoin || given);

  const createCard = (
    <form
      className={`re-card ${!joinFirst ? 're-host-card' : ''}`}
      aria-label="Host a new room"
      onSubmit={(e) => {
        e.preventDefault();
        if (named && !busy) void create();
      }}
    >
      <div className="re-cardhead">
        <div>
          <span className="re-host-pill">★ Host</span>
          <h2>{dash ? 'Dine-In Dash room' : 'Host a room'}</h2>
        </div>
        <span className="re-chip">Up to {dash ? 4 : OPEN_ROOM_MAX}</span>
      </div>
      {dash ? <p className="re-note">Invite friends and race on your own phones.</p> : <>
        <span className="re-label" id="re-mode">
          How you're playing
        </span>
        <div className="re-seg" role="radiogroup" aria-labelledby="re-mode">
          <button type="button" role="radio" aria-checked={mode === 'phones'} className={mode === 'phones' ? 'on' : ''} onClick={() => setMode('phones')}>
            <svg aria-hidden viewBox="0 0 24 24" width="18" height="18">
              <rect x="7" y="3" width="10" height="18" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M11 18h2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            Own phones
          </button>
          <button type="button" role="radio" aria-checked={mode === 'pass'} className={mode === 'pass' ? 'on' : ''} onClick={() => setMode('pass')}>
            <svg aria-hidden viewBox="0 0 24 24" width="18" height="18">
              <rect x="3" y="5" width="18" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M9 20h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            Pass &amp; play
          </button>
        </div>
        {mode === 'pass' && <p className="re-note">Pass &amp; play needs no room: pick any game and choose Play on this screen.</p>}
      </>}
      {error?.where === 'create' && <p className="warn">{error.text}</p>}
      <button className="re-primary" type="submit" disabled={mode === 'phones' && (!named || busy !== null)}>
        {mode === 'pass' ? (
          'Choose a game →'
        ) : busy === 'create' ? (
          'Opening room…'
        ) : (
          <>
            <span aria-hidden>+ </span>Host room
          </>
        )}
      </button>
    </form>
  );

  const joinCard = (
    <form
      className={`re-card ${joinFirst ? 're-focus re-party-invite' : ''}`}
      aria-label="You’re Invited"
      onSubmit={(e) => {
        e.preventDefault();
        if (codeOk && named && !busy) void join();
      }}
    >
      {joinFirst ? (
        <div className="re-letter">
          <div className="re-letter-flap" aria-hidden />
          <div className="re-letter-seal" aria-hidden>
            <WaxSeal size={72} />
          </div>
          <span className="re-party-eyebrow">{given ? 'A Personal Invitation' : 'All Here House Party'}</span>
          <h2 className="re-party-title">You’re Invited</h2>
          <div className="re-letter-rule" aria-hidden>
            <span>✦</span>
          </div>
          <p className="re-letter-dear">Dear {name.trim() || 'Guest'},</p>
          <p className="re-letter-body">
            {given && codeOk
              ? <>The pleasure of your company is requested at the <strong>All Here</strong> table. A seat has been saved for you in room <strong className="re-letter-code">{clean}</strong>.</>
              : <>The pleasure of your company is requested at the <strong>All Here</strong> table. Pull Up A Chair: enter your 5-character invitation code below to RSVP.</>}
          </p>
          <p className="re-letter-sign">
            <span className="re-letter-sign-k">With warm regards,</span>
            <strong className="re-letter-sign-v">{hostName ?? 'Your Host'}</strong>
          </p>
          <span className="re-letter-rsvp">RSVP</span>
        </div>
      ) : (
        <div className="re-cardhead">
          <div>
            <span className="re-eyebrow">{given ? 'Invite ready' : 'Have an invite?'}</span>
            <h2>You’re Invited</h2>
          </div>
          {given && <span className="re-chip re-chip-live">Code filled</span>}
        </div>
      )}
      <div className="re-code">
        <input
          aria-label="Room code"
          value={clean}
          maxLength={7}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          inputMode="text"
          onChange={(e) => setCode(e.target.value)}
        />
        <div className="re-boxes" aria-hidden>
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className={`re-box ${i === Math.min(clean.length, 4) ? 'cur' : ''} ${clean[i] ? 'full' : ''}`}>
              {clean[i] ?? ''}
            </span>
          ))}
        </div>
      </div>
      {!named && codeOk && <p className="re-note">Add your display name above to accept the invite.</p>}
      {error?.where === 'join' && <p className="warn">{error.text}</p>}
      <button className={joinFirst ? 're-primary' : 're-outline'} type="submit" disabled={!codeOk || !named || busy !== null}>
        {busy === 'join' ? 'Joining…' : codeOk ? `Accept Invite · ${clean} →` : 'Accept Invite'}
      </button>
      <button className="re-link" type="button" disabled={!codeOk || busy !== null} onClick={() => void join(true)}>
        Join as the table screen (Spades on a TV or tablet)
      </button>
    </form>
  );

  return (
    <main className="setup room re-page">
      <div className="setup-bar re-bar">
        <button className="re-back" aria-label="Back to home" onClick={onBack}>
          ‹ Home
        </button>
        <span className="re-title">{joinFirst ? 'You’re Invited' : 'Host or join'}</span>
      </div>
      {intro && <BrandLockup height={44} className="re-brand" intro />}
      <h1 className="re-h1">{joinFirst ? 'You’re Invited.' : 'Host a room.'}</h1>
      <p className="re-sub">
        {joinFirst
          ? (hostName ? `${hostName} opened a table for you. Enter your name below to join.` : 'Enter your name and 5-character invitation code to take your seat.')
          : 'Open a private table as the host, or enter a 5-character code to join friends.'}
      </p>

      <div className={`re-identity ${!joinFirst ? 're-host-box' : ''}`}>
        <div className="re-id-head">
          <label className="re-label" htmlFor="re-name">
            {joinFirst ? 'Guest name' : 'Host name'}
          </label>
          {!joinFirst && <span className="re-host-pill">★ Host</span>}
        </div>
        <div className="re-name">
          <span className={`re-avatar ${!joinFirst ? 'is-host' : ''}`} aria-hidden>
            {initial}
          </span>
          <input id="re-name" aria-label="Your name" value={name} maxLength={16} autoComplete="nickname" placeholder="Your name" onChange={(e) => setName(e.target.value)} />
        </div>
      </div>

      {joinFirst ? joinCard : createCard}

      <div className="re-divider" aria-hidden>
        <span>{joinFirst ? 'Or host your own' : 'Or join an invite'}</span>
      </div>

      {joinFirst ? createCard : joinCard}
    </main>
  );
}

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

  const join = async (asTable = false) => {
    setBusy(true);
    setError(null);
    if (!asTable) rememberName(name.trim());
    const r = asTable
      ? await roomCall({ action: 'watch', code: clean, name: 'Table screen' })
      : await roomCall({ action: 'join', code: clean, name: name.trim() || 'Player' });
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
        <button className="ghost" aria-label="Back to games" onClick={onBack}>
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
        <p className="note">Playing Spades around one TV or tablet? Open the room on that screen as the table: it shows the trick and the score, and never anyone’s cards.</p>
        <div className="actions">
          <button type="button" disabled={!CODE_RE.test(clean) || busy} onClick={() => void join(true)}>
            Join as the table screen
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
  // Leaving tells the room, so your seat goes and everyone sees you left.
  const onExit = useCallback(() => {
    rememberRoom(null);
    void roomCall({ action: 'leave', code: initial.code }).catch(() => {});
    leave();
  }, [leave, initial.code]);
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
  const [editingIdentity, setEditingIdentity] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [readyBusy, setReadyBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const leftRecently = (view.departed ?? []).filter((d) => view.serverNow - d.at < 45_000);
  const [inviteStatus, setInviteStatus] = useState<'copied' | 'manual' | null>(null);
  const inviteField = useRef<HTMLInputElement>(null);
  const game = gameById(view.config.game);
  const me = view.members.find((m) => m.seat === view.seat);
  const players = view.members.filter((m) => !isTableSeat(m.seat));
  const tables = view.members.filter((m) => isTableSeat(m.seat));
  const amTable = isTableSeat(view.seat);
  const waitingFor = view.config.seats.filter((s) => s === 'remote').length - players.length;
  const readyCount = players.filter((m) => m.ready).length;
  const allReady = players.length > 0 && readyCount === players.length;
  const amReady = Boolean(me?.ready);
  const open = isOpenRoom(view.config);
  const amHost = me?.userId === view.host;
  const rawHostName = view.members.find((m) => m.userId === view.host)?.name;
  const hostName = rawHostName ?? 'the host';
  const link = roomLink(view.code, rawHostName);

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard is unavailable.');
      await navigator.clipboard.writeText(link);
      setInviteStatus('copied');
    } catch {
      const field = inviteField.current;
      field?.focus();
      field?.select();
      field?.setSelectionRange(0, link.length);
      setInviteStatus('manual');
    }
  };

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: game ? `You’re Invited · ${game.name}` : 'You’re Invited · All Here',
          text: inviteLetter(rawHostName, game?.name, view.code),
          url: link,
        });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    await copy();
  };

  const toggleReady = async () => {
    if (readyBusy || amTable) return;
    setError(null);
    setReadyBusy(true);
    const r = await roomCall({ action: 'ready', code: view.code, ready: !amReady });
    setReadyBusy(false);
    if (r.ok) accept(r.view);
    else setError(r.error);
  };

  const start = async () => {
    setError(null);
    const r = await roomCall({ action: 'start', code: view.code });
    if (r.ok) accept(r.view);
    else setError(r.error);
  };

  const seatsTotal = open ? OPEN_ROOM_MAX : view.config.seats.length;
  const filled = open ? players.length : view.config.seats.filter((k, i) => k !== 'remote' || view.members.some((m) => m.seat === i)).length;
  const rows = view.config.profiles.map((profile, seat) => ({
    seat, profile, member: view.members.find((m) => m.seat === seat), kind: view.config.seats[seat]!,
  }));
  const myProfile = view.config.profiles[view.seat];
  const variant = game?.id === 'settable' ? 'Dine-In Dash' : variantLabel(game, view.config.variant);
  // The house rules the host actually chose, as labelled at setup.
  const ruleLabels = (game?.settings ?? []).flatMap((st) => {
    const o = st.options.find((x) => x.id === view.config.settings?.[st.id]);
    return o ? [o.label] : [];
  });
  const canStart = !open && waitingFor <= 0 && allReady;
  const status = !amHost
    ? (open
      ? `Waiting for ${hostName} to pick a game.`
      : waitingFor > 0
        ? `Waiting for ${waitingFor} more to join.`
        : !allReady
          ? `Waiting for everyone to hit Ready (${readyCount}/${players.length}).`
          : `Everyone is ready! Waiting for ${hostName} to start.`)
    : null;

  return (
    <main className={`setup room wr-page ${game?.theme ?? ''}`}>
      <div className="setup-bar wr-bar">
        <button className="re-back wr-leave" onClick={() => setConfirmLeave(true)}>
          Leave room
        </button>
        <span className={`wr-live ${live ? 'on' : ''}`}>
          <i aria-hidden /> {live ? 'Live lobby' : 'Connecting…'}
        </span>
      </div>

      {leftRecently.length > 0 && (
        <p className="wr-departed" role="status">
          {leftRecently.map((d) => d.name).join(' and ')} left the room.
        </p>
      )}
      {confirmLeave && (
        <Portal>
          <div className="sheet-backdrop" onClick={() => setConfirmLeave(false)}>
            <section className="sheet room-menu" role="dialog" aria-modal="true" aria-label="Leave the room?" onClick={(e) => e.stopPropagation()}>
              <div className="sheet-head"><h2>Leave room {view.code}?</h2></div>
              <p className="note">Your seat goes and everyone sees that you left. You can come back with the code.</p>
              <button className="primary wr-leave-yes" onClick={onExit}>Leave room</button>
              <button className="ghost" onClick={() => setConfirmLeave(false)}>Stay</button>
            </section>
          </div>
        </Portal>
      )}

      <section className="wr-invite room-code" aria-label="Room code">
        <div className="re-id-head" style={{ width: '100%' }}>
          <span className="wr-eyebrow">{amHost ? 'Room invite code' : 'You’re Invited · Room code'}</span>
          {rawHostName && <span className="re-host-pill">★ Host · {rawHostName}</span>}
        </div>
        <strong>{view.code}</strong>
        <input className="wr-link" aria-label="Room invite link" ref={inviteField}
          value={link} readOnly inputMode="none" onFocus={(event) => event.currentTarget.select()} />
        <div className="wr-actions">
          <button className="wr-share" aria-label="Share link" onClick={() => void share()}>
            <svg aria-hidden viewBox="0 0 24 24" width="18" height="18">
              <path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Share
          </button>
          <button className="wr-copy" onClick={() => void copy()}>
            <svg aria-hidden viewBox="0 0 24 24" width="18" height="18">
              <rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M5 15V6a2 2 0 0 1 2-2h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            {inviteStatus === 'copied' ? 'Copied' : 'Copy'}
          </button>
        </div>
        {inviteStatus === 'manual' && <p className="wr-invite-feedback" role="status">Copy the selected link or share the room code.</p>}
      </section>

      <section className="wr-game room-game" aria-label="Game">
        <span className={`wr-gameicon ${game ? game.theme : 'empty'}`} aria-hidden>
          {game ? (
            <>
              <span className="wr-gameinit">{game.name[0]}</span>
              <img className="cover-art" src={`/covers/${game.id}.webp`} alt="" onError={(e) => e.currentTarget.remove()} />
            </>
          ) : (
            '?'
          )}
        </span>
        <div className="wr-gametext">
          <span className="wr-eyebrow blue">{open ? 'No game yet' : 'Queued game'}</span>
          {open ? (
            <p>{amHost ? 'No game yet. Share the code, then pick a game when everyone is in.' : `No game yet. ${hostName} picks the game.`}</p>
          ) : (
            <>
              <h1 className="wr-gamename">{game?.name ?? view.config.game}</h1>
              <span className="wr-gamesub">
                {[`${view.config.seats.length} players`, variant, ...ruleLabels].filter(Boolean).join(' · ')}
              </span>
            </>
          )}
        </div>
        <div className="wr-game-btns">
          {!open && game && (
            <button type="button" className="wr-rules-btn" onClick={() => setShowRules(true)}>
              Rules
            </button>
          )}
          {amHost && (
            <button className={open ? 'wr-pick' : 'wr-change'} onClick={() => setPicking(true)}>
              {open ? 'Pick a game' : 'Change'}
            </button>
          )}
        </div>
      </section>

      <div className="wr-listhead">
        <h2>Players in room</h2>
        <span className="wr-rollcall">
          <BrandMark size={34} filled={rollCallHeads(filled, seatsTotal)} />
          {filled} / {seatsTotal} seats
        </span>
      </div>
      <ol className="wr-list seats">
        {rows.map(({ seat, profile, member, kind }) => {
          const isMe = seat === view.seat;
          const occupied = kind !== 'remote' || Boolean(member);
          const shown = kind === 'remote' ? (member?.name ?? 'Open seat') : profile.name;
          const sub =
            kind === 'remote'
              ? member
                ? [isMe ? 'You' : null, member.stats ? 'Stats saved' : null].filter(Boolean).join(' · ') || 'In the room'
                : 'Waiting to join…'
              : computerLabel(kind, game?.chanceOnly);
          const seatReady = kind !== 'remote' || Boolean(member?.ready);
          return (
            <li key={seat} className={`wr-row room-seat ${occupied ? '' : 'empty'}`} style={{ '--seat': colourHex(profile.colour) } as CSSProperties}>
              <span className={`wr-avatar ${isMe ? 'me' : ''}`} aria-hidden>
                {occupied ? <Icon id={profile.icon} size={32} /> : '?'}
              </span>
              <div className="wr-who">
                <span className="wr-name">
                  {shown}
                  {member && member.userId === view.host && <span className="wr-host">★ Host</span>}
                </span>
                <span className="wr-sub">{sub}</span>
              </div>
              {occupied && !open && (
                <span className={`wr-ready-badge ${seatReady ? 'is-ready' : ''}`}>
                  {seatReady ? '✓ Ready' : 'Not ready'}
                </span>
              )}
              {isMe && member && !member.stats && (
                <button className="wr-save" onClick={() => setLocking(true)}>
                  Save my stats
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {me && !amTable && myProfile && (
        <section className="wr-identity" aria-label="Your player identity">
          <button type="button" className="wr-save" aria-expanded={editingIdentity} onClick={() => setEditingIdentity(!editingIdentity)}>
            Change your token &amp; colour
          </button>
          {editingIdentity && (
            <RoomIdentityEditor
              profile={myProfile}
              takenColours={view.config.profiles.filter((_, seat) => seat !== view.seat).map((p) => p.colour)}
              onSave={async (identity) => {
                const result = await roomCall({ action: 'identity', code: view.code, ...identity });
                if (!result.ok) return result.error;
                accept(result.view);
                setEditingIdentity(false);
                return null;
              }}
            />
          )}
        </section>
      )}
      {open && players.length < OPEN_ROOM_MAX && (
        <p className="wr-more">
          <span>
            + Up to {OPEN_ROOM_MAX - players.length} more can join with the code
          </span>
          <b>{view.code}</b>
        </p>
      )}
      {tables.length > 0 && (
        <p className="note table-screens">
          Table screen{tables.length > 1 ? 's' : ''}: {tables.map((t) => (t.seat === view.seat ? `${t.name} (this screen)` : t.name)).join(', ')} · shows the table, never anyone’s cards
        </p>
      )}
      {amTable && <p className="note">This is the table screen. Everyone plays and sees their own cards on their own phone.</p>}

      {notice && <p className="note good">{notice}</p>}
      {error && <p className="warn">{error}</p>}
      <div className="wr-foot">
        <div className="wr-footline">
          {status ? (
            <p className="note room-wait" role="status">
              {status}
            </p>
          ) : (
            <span>
              {open
                ? 'Pick a game to start'
                : waitingFor > 0
                  ? `Waiting for ${waitingFor} more to join`
                  : allReady
                    ? 'Everyone is ready!'
                    : `${readyCount} of ${players.length} ready`}
            </span>
          )}
          <span>All players hit Ready</span>
        </div>
        {!open && me && !amTable && (
          <button
            type="button"
            className={`wr-ready-btn ${amReady ? 'is-ready' : ''}`}
            aria-pressed={amReady}
            disabled={readyBusy}
            onClick={() => void toggleReady()}
          >
            {amReady ? '✓ Ready (tap to undo)' : 'Hit Ready'}
          </button>
        )}
        {amHost && !open && (
          <button
            className="wr-start"
            aria-label={waitingFor > 0 ? `Waiting for ${waitingFor} more` : !allReady ? 'Waiting for everyone to hit Ready' : 'Start game'}
            disabled={!canStart}
            onClick={() => void start()}
          >
            {waitingFor > 0
              ? `Waiting for ${waitingFor} more`
              : !allReady
                ? `Waiting for Ready (${readyCount}/${players.length})`
                : `▶ Start ${game?.name ?? 'game'}`}
          </button>
        )}
        <button className="re-link" onClick={() => setShowStats(true)}>
          Player stats
        </button>
      </div>
      {showRules && game && <RulesSheet gameId={game.id} title={game.name} onClose={() => setShowRules(false)} />}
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
          people={players.length}
          current={view.config}
          onClose={() => setPicking(false)}
          onPick={async (config) => {
            const r = await roomCall({ action: 'switch', code: view.code, config, ...(config.game === 'sketch' ? { recent: recentSketchWords() } : {}) });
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

function RoomIdentityEditor({ profile, takenColours, onSave }: {
  profile: Identity;
  takenColours: Identity['colour'][];
  onSave: (identity: Identity) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState<Identity>({ icon: profile.icon, colour: profile.colour });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = draft.icon !== profile.icon || draft.colour !== profile.colour;

  async function save() {
    if (!changed || saving) return;
    setSaving(true);
    const result = await onSave(draft);
    if (result !== null) {
      setSaving(false);
      setError(result);
    }
  }

  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      void save();
    }}>
      <fieldset className="identity-editor" disabled={saving}>
        <IdentityPicker profile={draft} takenColours={takenColours} onChange={(patch) => {
          setError(null);
          setDraft((previous) => ({ ...previous, ...patch }));
        }} />
        {error && <p role="alert" className="warn">{error}</p>}
        <button type="submit" className="wr-start" disabled={!changed || saving}>
          {saving ? 'Saving…' : 'Save token & colour'}
        </button>
      </fieldset>
    </form>
  );
}

function variantLabel(game: GameInfo | undefined, variant: string | undefined): string | null {
  if (game?.id === 'checkers' && variant === 'modern') return 'Modern';
  const id = game?.id === 'sketch' ? sketchPackId(variant) : variant;
  return game?.variants?.find((v) => v.id === id)?.label ?? null;
}

/** Every game that can be played in a room (Top 10 by default, or full roster in Vault mode). */
function roomGames(): GameInfo[] {
  return lobbyGames(isVaultEnabled())
    .flatMap((g) => [g, ...(g.modes ?? []).filter((m) => m.id !== g.id).map((m) => gameById(m.id)!)])
    .filter((g) => g.ready && isOnlineGame(g.id));
}
const roomGameName = (g: GameInfo) => {
  const host = modeHost(g);
  const mode = host.modes?.find((m) => m.id === g.id);
  return host !== g && mode ? `${host.name} · ${mode.label}` : g.name;
};

/** Why this group cannot play `g` together (computers fill missing seats where allowed), or null if it can. */
export function whyNotFit(g: GameInfo, people: number): string | null {
  if (people > g.maxPlayers) return `${g.name} is for up to ${g.maxPlayers} players, and ${people} people are in the room. Pick another game; nobody has to leave.`;
  if (g.humansOnly && people < g.minPlayers) return `${g.name} needs at least ${g.minPlayers} people and computers can’t play it. Wait for more people to join, or pick another game.`;
  return null;
}

function GamePicker({
  people,
  current,
  onPick,
  onClose,
}: {
  people: number;
  current: RoomConfig;
  onPick: (config: { game: OnlineGameId; variant?: string; settings?: Record<string, string>; computerLevel?: AiLevel }) => Promise<string | null>;
  onClose: () => void;
}) {
  const ROOM_GAMES = roomGames();
  const fits = (g: GameInfo) => whyNotFit(g, people) === null;
  const [id, setId] = useState<string>(ROOM_GAMES.some((g) => g.id === current.game && fits(g)) ? current.game : (ROOM_GAMES.find(fits)?.id ?? ''));
  const picked = ROOM_GAMES.find((g) => g.id === id);
  const reason = picked ? whyNotFit(picked, people) : null;
  const game = reason ? undefined : picked;
  const variants = (game ? variantsFor(game, Math.max(people, game.minPlayers)) : []).filter((v) => v.id !== game?.wordsInputVariant);
  const [variant, setVariant] = useState<string | undefined>(id === current.game ? current.variant : undefined);
  const [settings, setSettings] = useState<Record<string, string>>(id === current.game ? (current.settings ?? {}) : {});
  const [busy, setBusy] = useState(false);
  const [computerLevel, setComputerLevel] = useState<AiLevel>(() => current.seats.find((seat) => seat !== 'remote') ?? 'simple');
  const [error, setError] = useState<string | null>(null);
  // Two steps: a tidy grouped list, then one game's options on its own page.
  const [step, setStep] = useState<'list' | 'detail'>('list');
  const choose = (gid: string) => {
    setId(gid);
    setVariant(undefined);
    setSettings({});
    setError(null);
  };
  const hosts = ROOM_GAMES.filter((g) => !g.modeOf);
  const modesFit = (g: GameInfo) => [g, ...ROOM_GAMES.filter((m) => m.modeOf === g.id)].some(fits);
  const fitting = hosts.filter(modesFit);
  const unfit = hosts.filter((g) => !modesFit(g));
  const host = picked ? modeHost(picked) : undefined;
  const modes = host?.modes?.map((m) => ({ ...m, game: ROOM_GAMES.find((g) => g.id === m.id) })).filter((m) => m.game) ?? [];
  const range = (g: GameInfo) => (g.minPlayers === g.maxPlayers ? `${g.maxPlayers} players` : `${g.minPlayers}–${g.maxPlayers} players`);
  const candidateVariant = game?.id === 'sketch' ? sketchPackId(variant) : variant;
  const chosenVariant = variants.some((v) => v.id === candidateVariant) ? candidateVariant : variants[0]?.id;
  const filled = game ? Math.max(0, game.minPlayers - people) : 0;

  return (
    <Portal theme={game?.theme}>
    <div className="sheet-backdrop" onClick={onClose}>
      <section className="sheet gp-sheet" role="dialog" aria-modal="true" aria-label="Pick a game" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Pick a game</h2>
          <button className="ghost" onClick={onClose}>
            Close
          </button>
        </div>
        {step === 'list' ? (
          <>
            <p className="note">{people} {people === 1 ? 'person' : 'people'} in the room. Tap a game.</p>
            {CATEGORIES.map((c) => {
              const list = fitting.filter((g) => g.category === c.id);
              if (!list.length) return null;
              return (
                <div className="gp-group" key={c.id}>
                  <h3><span aria-hidden>{c.mark}</span> {c.label}</h3>
                  <div className="gp-grid">
                    {list.map((g) => (
                      <button key={g.id} className={`gp-tile ${host?.id === g.id ? 'on' : ''}`} aria-pressed={host?.id === g.id}
                        onClick={() => { choose(fits(g) ? g.id : (ROOM_GAMES.find((m) => m.modeOf === g.id && fits(m))?.id ?? g.id)); setStep('detail'); }}>
                        <strong>{g.name}</strong>
                        <small>{range(g)}</small>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {unfit.length > 0 && (
              <details className="gp-unfit">
                <summary>Not for {people} {people === 1 ? 'person' : 'people'} · {unfit.length}</summary>
                <ul>{unfit.map((g) => <li key={g.id}><b>{g.name}</b> · {range(g)}</li>)}</ul>
              </details>
            )}
          </>
        ) : (
          <>
            <button className="ghost gp-back" onClick={() => setStep('list')}>‹ All games</button>
            {host && <h3 className="gp-name">{host.name}</h3>}
            {modes.length > 1 && (
              <div className="sheet-section">
                <h3>Mode</h3>
                <div className="chips">
                  {modes.map((m) => (
                    <button key={m.id} className={`chip wide ${m.id === id ? 'on' : ''} ${fits(m.game!) ? '' : 'unfit'}`} aria-pressed={m.id === id} onClick={() => choose(m.id)}>
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {step === 'detail' && game && (
          <>
            <p className="note">{game.id === 'settable' ? 'Dine-In Dash · Race the same puzzles on your own clocks.' : game.tagline}</p>
            {variants.length > 0 && (() => {
              const variantTitle = game.variantLabel ?? 'Version';
              return (
                <div className="sheet-section">
                  <h3>{variantTitle}</h3>
                  {variants.length > DROPDOWN_THRESHOLD ? (
                    <OptionDropdown label={variantTitle} options={variants} selected={chosenVariant} onSelect={setVariant} />
                  ) : (
                    <div className="chips">
                      {variants.map((v) => (
                        <button key={v.id} className={`chip wide ${v.id === chosenVariant ? 'on' : ''}`} aria-pressed={v.id === chosenVariant} onClick={() => setVariant(v.id)}>
                          {v.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
            {(game.settings ?? []).map((st) => {
              const value = settings[st.id] ?? st.options[0]!.id;
              return (
                <div className="sheet-section" key={st.id}>
                  <h3>{st.label}</h3>
                  {st.options.length > DROPDOWN_THRESHOLD ? (
                    <OptionDropdown label={st.label} options={st.options} selected={value} onSelect={(nextId) => setSettings({ ...settings, [st.id]: nextId })} />
                  ) : (
                    <div className="chips">
                      {st.options.map((o, i) => (
                        <Fragment key={o.id}>
                        {o.group && o.group !== st.options[i - 1]?.group && <span className="opt-group">{o.group}</span>}
                        <button className={`chip wide ${o.id === value ? 'on' : ''}`} aria-pressed={o.id === value} onClick={() => setSettings({ ...settings, [st.id]: o.id })}>
                          {o.label}
                        </button>
                        </Fragment>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {filled > 0 && !game.chanceOnly && !game.sharedDifficulty && <label className="sheet-section">
              Computer difficulty
              <select aria-label="Computer difficulty" value={computerLevel} onChange={(event) => setComputerLevel(event.target.value as AiLevel)}>
                <ComputerOptions />
              </select>
            </label>}
            {filled > 0 && <p className="note">Needs {game.minPlayers} players: {filled === 1 ? 'a computer takes' : `${filled} computers take`} the empty {filled === 1 ? 'seat' : 'seats'} until someone joins.</p>}
          </>
        )}
        <div className="actions gp-actions">
          {step === 'detail' && reason && (
            <p className="warn" role="status">
              {reason}
            </p>
          )}
          {error && <p className="warn">{error}</p>}
          <button
            className="primary"
            disabled={step !== 'detail' || !game || busy}
            onClick={async () => {
              if (!game || !isOnlineGame(game.id)) return;
              setBusy(true);
              const err = await onPick({ game: game.id, variant: chosenVariant, settings, computerLevel: !game.chanceOnly && filled > 0 ? computerLevel : undefined });
              setBusy(false);
              setError(err);
            }}
          >
            {busy ? 'Choosing…' : step === 'list' ? 'Tap a game above' : `Choose ${game ? roomGameName(game) : ''}`}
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
  const [pauseBusy, setPauseBusy] = useState(false);
  const [liveView, setLiveView] = useState<SeatView>(view);
  const clockOffset = useRef(view.serverNow - Date.now());
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const onError = useCallback((text: string) => {
    const key = Date.now();
    setToast({ text, key });
    setTimeout(() => setToast((t) => (t?.key === key ? null : t)), 4000);
  }, []);
  const onView = useCallback(
    (v: SeatView) => {
      clockOffset.current = v.serverNow - Date.now();
      setLiveView(v);
      if (v.phase === 'lobby') onLobby(v);
    },
    [onLobby],
  );
  const [online] = useState(() => ({ code: view.code, mySeat: view.seat, initial: view, onError, onView }));
  const over = () => liveView.phase === 'over' || Boolean(document.querySelector('.result'));
  const backToLobby = async () => {
    setBusy(true);
    const r = await roomCall({ action: 'lobby', code: view.code });
    setBusy(false);
    if (r.ok) onLobby(r.view);
    else onError(r.error);
  };
  const humanCount = liveView.config.seats.filter((s) => s === 'remote').length;
  const canUsePause = humanCount >= 2 && liveView.phase === 'playing' && !isTableSeat(liveView.seat);
  const myPauseMs = liveView.pauseBanks?.[liveView.seat] ?? PAUSE_BANK_MS;
  const nowServer = useCallback(() => Date.now() + clockOffset.current, []);

  const requestPause = async () => {
    if (pauseBusy || !canUsePause || liveView.paused || myPauseMs <= 0) return;
    setPauseBusy(true);
    const r = await roomCall({ action: 'pause', code: view.code });
    setPauseBusy(false);
    if (r.ok) onView(r.view);
    else onError(r.error);
  };

  const requestResume = async () => {
    if (pauseBusy || !liveView.paused) return;
    setPauseBusy(true);
    const r = await roomCall({ action: 'resume', code: view.code });
    setPauseBusy(false);
    if (r.ok) onView(r.view);
    else onError(r.error);
  };

  const forfeitedName =
    liveView.forfeitedSeat !== undefined && liveView.forfeitedSeat !== null
      ? liveView.config.profiles[liveView.forfeitedSeat]?.name ?? `Player ${liveView.forfeitedSeat + 1}`
      : null;

  const pauseEntries = humanCount >= 2
    ? liveView.config.seats.flatMap((kind, seat) =>
        kind === 'remote'
          ? [{
              seat,
              name: liveView.config.profiles[seat]?.name ?? `Player ${seat + 1}`,
              remainingMs: liveView.pauseBanks?.[seat] ?? PAUSE_BANK_MS,
            }]
          : [],
      )
    : [];

  return (
    <>
      {((canUsePause && !liveView.paused) || (liveView.phase === 'playing' && pauseEntries.length >= 2)) && (
        <div className="ah-pause-dock">
          {canUsePause && !liveView.paused && (
            <button
              type="button"
              className="ah-pause-btn"
              disabled={pauseBusy || myPauseMs <= 0}
              aria-label={`Pause game (${formatPauseClock(myPauseMs)} left)`}
              onClick={() => void requestPause()}
            >
              <PauseIcon />
              <span>Pause · {formatPauseClock(myPauseMs)}</span>
            </button>
          )}
          {liveView.phase === 'playing' && pauseEntries.length >= 2 && (
            <PauseBankStrip entries={pauseEntries} activeSeat={liveView.paused?.seat ?? null} />
          )}
        </div>
      )}
      {forfeitedName && (
        <p className="ah-forfeit-banner" role="status">
          {forfeitedName}’s 3-minute pause expired — forfeited the match.
        </p>
      )}
      <GameLoader onExit={() => setMenu(true)}>
        <GameFor view={view} online={online} onExit={() => setMenu(true)} />
      </GameLoader>
      {liveView.paused && liveView.phase === 'playing' && (
        <PauseOverlay
          paused={liveView.paused}
          nowMs={nowServer}
          canResume={liveView.paused.seat === liveView.seat}
          busy={pauseBusy}
          onResume={() => void requestResume()}
        />
      )}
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
            <p className="note">Your seat goes, the game ends for everyone, and they all see that you left.</p>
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
    case 'settable':
      return <DashRoomScreen profiles={config.profiles} online={online} onExit={onExit} />;
    case 'ultimate-ttt':
      return <UtttScreen {...common} />;
    case 'morris':
      return <MorrisScreen {...common} />;
    case 'four':
      return <FourScreen {...common} variant={fourVariant(config.variant)} />;
    case 'chess':
      return <ChessScreen {...common} mode={chessMode(config.variant)} minutes={chessMinutes(config.settings?.minutes)} />;
    case 'stash':
      return <StashScreen {...common} />;
    case 'five-dice':
      return <FiveDiceScreen {...common} />;
    case 'ludi':
      return <LudiScreen {...common} />;
    case 'hiddenlink':
      return <HiddenLinkScreen {...common} puzzles={linkPuzzles(config.settings?.puzzles)} />;
    case 'crosswords':
      return <CrossWordsScreen {...common} puzzle={crossPuzzle(config.settings?.puzzle)} mode={crossMode(config.settings?.mode)} />;
    case 'redherring':
      return <RedHerringTableScreen {...common} level={redHerringLevel(config.settings?.level)} />;
    case 'tug':
      return <TugScreen {...common} limit={tugLimit(config.settings?.limit)} level={tugLevel(config.settings?.level)} kinds={tugKinds(config.settings?.kinds)} />;
    case 'clockclash':
      return <ClockClashScreen {...common} rounds={clockRounds(config.settings?.rounds)} clock={clockBank(config.settings?.clock)} pack={clockPack(config.settings?.pack)} />;
    case 'thinktwice':
      return <ThinkScreen {...common} puzzles={thinkCount(config.settings?.puzzles)} />;
    case 'riddles':
      return <RiddleScreen {...common} riddles={riddleCount(config.settings?.riddles)} level={riddleLevel(config.settings?.level)} />;
    case 'hangman':
      return <HangmanScreen {...common} rounds={hangmanRounds(config.settings?.rounds)} />;
    case 'lowbattery':
      return <LowBatteryRoomScreen {...common} online={online} />;
    case 'memoryvault':
      return <MemoryVaultRoomScreen {...common} online={online} />;
    case 'grammar':
      return <GrammarRoomScreen {...common} online={online} />;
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
      return <CheckersScreen {...common} variant={checkersVariant(config.variant)} />;
    case 'imposter':
      return <ImposterScreen {...common} options={imposterOptions(config.variant, config.settings)} />;
    case 'mystery':
      return <MysteryScreen {...common} options={mysteryOptions(config.variant, config.profiles.map((p) => p.name))} />;
    case 'sketch':
      return <SketchRoomScreen profiles={config.profiles} seats={common.seats} timerOn={config.timerOn} variant={config.variant} rounds={config.settings?.rounds} online={online} onExit={onExit} />;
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

import { recentSketchWords } from '../games/sketch/recent';
import { lazy, useEffect, useRef, useState, type JSX, type RefObject } from 'react';
import { gameById, turnSeconds, type GameInfo } from '../games/catalog';
import { checkersVariant } from '../games/checkers/rules';
import { fourVariant } from '../games/four/rules';
import { bingoDaub, bingoPattern, linkPuzzles, crossMode, crossPuzzle, redHerringLevel, riddleCount, riddleLevel, thinkCount, dominoTarget, hangmanRounds, lbRounds, lbLevel, gsCards, gsMode, mvCards, mvStudy, clockRounds, clockBank, clockPack, tugLimit, tugLevel, tugKinds, isOnlineGame, imposterOptions, mysteryOptions, spadesSettings } from '../games/options';
import { warLength } from '../games/war/rules';
import type { BoardSize } from '../games/go/rules';
import { EVERYDAY_ID, sketchThemeLabel, wordsFor } from '../games/sketch/words';
import type { SpadesSettings } from '../games/spades/rules';
import { localFixtureMode, onlineAvailable, roomCall } from '../online/client';
import type { SeatView } from '../online/protocol';
import { defaultProfile } from './players';
import { Lobby } from './Lobby';
import { StashScreen, FiveDiceScreen, SolitaireScreen, GameLoader, UtttScreen, UtttTutorial, CheckersScreen, CheckersTutorial, MorrisScreen, LudiScreen, DominoScreen, HangmanScreen, LowBatteryScreen, LowBatteryRoomScreen, GrammarRoomScreen, MemoryVaultScreen, HiddenLinkScreen, CrossWordsScreen, RedHerringScreen, RedHerringTableScreen, RiddleScreen, ThinkScreen, ClockClashScreen, TugScreen, BingoScreen, WarScreen, TttScreen, FourScreen, GoFishScreen, MorrisTutorial, GoScreen, GoTutorial, SketchScreen, SketchTutorial, CorneredScreen, CorneredTutorial, SpadesScreen, ImposterScreen, MysteryScreen, SpadesTutorial } from './screens';
import { Setup, type SetupResult } from './Setup';

const DailyLink = lazy(() => import('../games/hiddenlink/DailyLink').then((m) => ({ default: m.DailyLink })));
import { RulesSheet } from './RulesSheet';
import { LocalPauseBar } from './PauseOverlay';
import { setShareGame } from './share';
import { dailyNumber } from '../games/redherring/dailyCore';
import { StatsSheet } from './Stats';
import { ConfirmSheet } from './ConfirmSheet';
import { track } from './analytics';
import { JoinRoom, RoomEntry, RoomScreen, normaliseCode, roomConfig, savedRoom } from './RoomScreen';
import { isMuted, play, playEntry, primeSound, setMuted } from './sound';

const TableScreen = lazy(() => import('../games/settable/TableScreen').then((m) => ({ default: m.TableScreen })));
const WarPlaytest = lazy(() => import('../games/hold/WarPlaytest').then((m) => ({ default: m.WarPlaytest })));
const ChessScreen = lazy(() => import('../games/chess/ChessScreen').then((m) => ({ default: m.ChessScreen })));
const HoldemScreen = lazy(() => import('../games/holdem/HoldemScreen').then((m) => ({ default: m.HoldemScreen })));

type Screen =
  | { name: 'settable'; date?: string; dash?: boolean }
  | { name: 'war-playtest'; fromWar?: boolean }
  | { name: 'chess' | 'holdem' }
  | { name: 'dailylink'; date?: string }
  | { name: 'rhdaily' }
  | { name: 'lobby'; intro?: boolean }
  | { name: 'setup'; game: GameInfo }
  | { name: 'tutorial'; game: GameInfo }
  | { name: 'practice'; game: GameInfo }
  | { name: 'play'; game: GameInfo; setup: SetupResult; round: number }
  | { name: 'join'; code?: string; hostName?: string; resume?: boolean; prefillName?: string; intro?: boolean }
  | { name: 'create'; prefillName?: string; intro?: boolean; dash?: boolean }
  | { name: 'room'; view: SeatView };

function screenFromSearch(search: string, allowSavedRoom: boolean): Screen {
  const params = new URLSearchParams(search);
  const table = params.get('table');
  if (table === 'dash') return { name: 'settable', dash: true };
  if (table !== null) return { name: 'settable', date: table };
  const link = params.get('link');
  if (link === 'daily') return { name: 'dailylink' };
  if (link !== null && /^\d{4}-\d{2}-\d{2}$/.test(link)) return { name: 'dailylink', date: link };
  if (params.get('daily') === 'redherring') return { name: 'rhdaily' };
  if (params.get('playtest') === 'war') return { name: 'war-playtest' };
  if (localFixtureMode && params.get('fixture')) return { name: 'lobby' };
  if (params.get('new') === '1') {
    window.history.replaceState(null, '', window.location.pathname);
    return { name: 'create', intro: true };
  }
  const view = params.get('view');
  if (view === 'create' && onlineAvailable) return { name: 'create' };
  if (view === 'join' && onlineAvailable) return { name: 'join' };
  const gameId = params.get('game');
  if (gameId) {
    const g = gameById(gameId);
    if (g) {
      if (g.id === 'settable') return { name: 'settable' };
      if (g.id === 'war' || g.id === 'hold-release') return { name: 'war-playtest', fromWar: g.id === 'war' };
      if (g.id === 'chess' || g.id === 'holdem') return { name: 'chess' === g.id ? 'chess' : 'holdem' };
      if (g.id === 'solitaire') {
        return { name: 'play', game: g, round: Date.now(), setup: { profiles: [defaultProfile(0)], seats: [{ kind: 'human' }], timerOn: false } };
      }
      return { name: 'setup', game: g };
    }
  }
  const code = params.get('room');
  if (!code) {
    const saved = allowSavedRoom && onlineAvailable ? savedRoom() : null;
    return saved ? { name: 'join', code: saved, resume: true } : { name: 'lobby', intro: allowSavedRoom };
  }
  const hostName = params.get('host')?.trim() || undefined;
  window.history.replaceState(null, '', window.location.pathname);
  return { name: 'join', code: normaliseCode(code), hostName, intro: true };
}

/** A shared link (`/?room=CODE`) opens the join screen with the code filled in. */
function firstScreen(): Screen {
  return screenFromSearch(window.location.search, true);
}

function urlForScreen(s: Screen): string | null {
  if (localFixtureMode && new URLSearchParams(window.location.search).has('fixture')) return null;
  const base = window.location.pathname;
  switch (s.name) {
    case 'lobby': return base;
    case 'create': return `${base}?view=create`;
    case 'join': return s.code ? `${base}?view=join` : `${base}?view=join`;
    case 'chess': return `${base}?game=chess`;
    case 'holdem': return `${base}?game=holdem`;
    case 'war-playtest': return `${base}?game=${s.fromWar ? 'war' : 'hold-release'}`;
    case 'settable': return s.dash ? `${base}?table=dash` : s.date ? `${base}?table=${encodeURIComponent(s.date)}` : `${base}?game=settable`;
    case 'dailylink': return s.date ? `${base}?link=${encodeURIComponent(s.date)}` : `${base}?link=daily`;
    case 'rhdaily': return `${base}?daily=redherring`;
    case 'setup': return `${base}?game=${encodeURIComponent(s.game.id)}`;
    default: return null;
  }
}

export function App() {
  useEffect(() => {
    const unlock = () => {
      primeSound();
      document.removeEventListener('touchstart', unlock);
      document.removeEventListener('pointerdown', unlock);
      document.removeEventListener('click', unlock);
    };
    document.addEventListener('touchstart', unlock, { passive: true });
    document.addEventListener('pointerdown', unlock, { passive: true });
    document.addEventListener('click', unlock);
    return () => {
      document.removeEventListener('touchstart', unlock);
      document.removeEventListener('pointerdown', unlock);
      document.removeEventListener('click', unlock);
    };
  }, []);
  const [screen, setScreen] = useState<Screen>(firstScreen);
  const [pendingLeave, setPendingLeave] = useState<{ title: string; message: string; then: () => void } | null>(null);
  const fromPop = useRef(false);
  const mounted = useRef(false);
  // Starts from the words this phone saw lately, so a new game reaches for other words first.
  const sketchPrompts = useRef<string[]>(recentSketchWords());
  const [muted, setMutedState] = useState(isMuted);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);

  const screenKey =
    screen.name === 'setup' || screen.name === 'play' || screen.name === 'tutorial' || screen.name === 'practice'
      ? `${screen.name}:${screen.game.id}`
      : screen.name;

  // Reset scroll to top and log screen view on view transitions.
  useEffect(() => {
    if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    track('screen_view', { screen: screenKey });
  }, [screenKey]);

  // Keep browser history in sync so Back / iOS swipe-back navigates within the app.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (fromPop.current) {
      fromPop.current = false;
      return;
    }
    const target = urlForScreen(screen);
    if (target && target !== `${window.location.pathname}${window.location.search}`) {
      window.history.pushState({ allHere: true }, '', target);
    }
  }, [screen]);

  useEffect(() => {
    const onPop = () => {
      fromPop.current = true;
      setPendingLeave(null);
      setRulesOpen(false);
      setStatsOpen(false);
      setScreen(screenFromSearch(window.location.search, false));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Local A/B fixture loader (?fixture=<name>), active only in offline fixture mode.
  useEffect(() => {
    if (!localFixtureMode) return;
    const fixture = new URLSearchParams(window.location.search).get('fixture');
    if (!fixture) return;
    let alive = true;
    void import('../online/localRooms').then(async ({ buildFixture }) => {
      const loaded = await buildFixture(fixture);
      if (!alive || !loaded) return;
      if (loaded.kind === 'home') setScreen({ name: 'lobby' });
      else if (loaded.kind === 'create') setScreen({ name: 'create', prefillName: loaded.prefillName });
      else if (loaded.kind === 'join') setScreen({ name: 'join', code: loaded.code, prefillName: loaded.prefillName });
      else if (loaded.kind === 'room') setScreen({ name: 'room', view: loaded.view });
    });
    return () => {
      alive = false;
    };
  }, []);
  // The game a room is on now (it can change while the room stays open).
  const [roomGame, setRoomGame] = useState<string | null>(null);
  // The game whose rules the "?" button shows, on screens where a game is in play.
  const rulesGame =
    screen.name === 'chess' || screen.name === 'holdem' || screen.name === 'settable' ? gameById(screen.name) :
    screen.name === 'rhdaily' ? gameById('redherring') :
    screen.name === 'play' || screen.name === 'practice' || screen.name === 'setup'
      ? screen.game
      : screen.name === 'room'
        ? gameById(roomGame ?? screen.view.config.game)
        : undefined;
  // Rules never block the start: they sit behind the How to play button.
  useEffect(() => setShareGame(rulesGame?.name), [rulesGame?.name]);
  const toSetup = (game: GameInfo) => {
    playEntry(game.id);
    if (game.id === 'solitaire') {
      setScreen({ name: 'play', game, round: Date.now(), setup: { profiles: [defaultProfile(0)], seats: [{ kind: 'human' }], timerOn: false } });
    } else if (game.id === 'settable') setScreen({ name: 'settable' });
    else if (game.id === 'war' || game.id === 'hold-release') setScreen({ name: 'war-playtest', fromWar: game.id === 'war' });
    else if (game.id === 'chess' || game.id === 'holdem') setScreen({ name: game.id });
    else setScreen({ name: 'setup', game });
  };
  const leaveTable = () => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('table')) return;
    url.searchParams.delete('table');
    window.history.replaceState(null, '', url);
  };
  const leaveLink = () => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('link')) return;
    url.searchParams.delete('link');
    window.history.replaceState(null, '', url);
  };
  const toLobby = () => {
    if (screen.name === 'settable') leaveTable();
    if (screen.name === 'dailylink') leaveLink();
    setScreen({ name: 'lobby' });
  };
  // Leaving mid-game loses it, so ask first; no question once the result is showing.
  const confirmLeave = (message: string, then: () => void) => () => {
    if (document.querySelector('.result')) {
      then();
      return;
    }
    setPendingLeave({ title: 'Leave this game?', message, then });
  };

  return (
    <>
      {pendingLeave && (
        <ConfirmSheet
          title={pendingLeave.title}
          message={pendingLeave.message}
          confirmLabel="Leave game"
          cancelLabel="Stay"
          onConfirm={() => {
            const action = pendingLeave.then;
            setPendingLeave(null);
            action();
          }}
          onCancel={() => setPendingLeave(null)}
        />
      )}
      {screen.name === 'settable' && (
        <GameLoader onExit={toLobby}>
          <TableScreen date={screen.date} dash={screen.dash} onExit={toLobby}
            onCreateRoom={onlineAvailable ? () => { leaveTable(); setScreen({ name: 'create' }); } : undefined}
            onCreateDashRoom={onlineAvailable ? () => { leaveTable(); setScreen({ name: 'create', dash: true }); } : undefined} />
        </GameLoader>
      )}
      {screen.name === 'war-playtest' && <GameLoader onExit={toLobby}><WarPlaytest onExit={toLobby} fromWar={screen.fromWar} /></GameLoader>}
      {screen.name === 'chess' && <GameLoader onExit={toLobby}><ChessScreen onExit={toLobby} /></GameLoader>}
      {screen.name === 'dailylink' && (
        <GameLoader onExit={toLobby}>
          <DailyLink date={screen.date} onExit={toLobby} onPlayFull={() => { const g = gameById('hiddenlink'); if (g) { leaveLink(); setScreen({ name: 'setup', game: g }); } }} />
        </GameLoader>
      )}
      {screen.name === 'rhdaily' && (
        <GameLoader onExit={toLobby}>
          <RedHerringScreen onExit={toLobby} daily={{ n: dailyNumber() }} />
        </GameLoader>
      )}
      {screen.name === 'holdem' && <GameLoader onExit={toLobby}><HoldemScreen onExit={toLobby} /></GameLoader>}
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
        {muted ? (
          <svg aria-hidden viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11 5L6 9H3v6h3l5 4V5z" />
            <path d="M22 9l-6 6M16 9l6 6" />
          </svg>
        ) : (
          <svg aria-hidden viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11 5L6 9H3v6h3l5 4V5z" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M18.5 5.5a9 9 0 0 1 0 13" />
          </svg>
        )}
      </button>
      {rulesGame && (
        <button className="mute rules-btn how-btn" aria-label={`How to play ${rulesGame.name}`} title="How to play" onClick={() => setRulesOpen(true)}>
          ?
        </button>
      )}
      {rulesOpen && rulesGame && <RulesSheet gameId={rulesGame.id} title={rulesGame.name} onClose={() => setRulesOpen(false)} />}
      {screen.name === 'lobby' && (
        <Lobby
          intro={screen.intro}
          onPick={toSetup}
          onDailyRh={() => {
            playEntry('redherring');
            setScreen({ name: 'rhdaily' });
          }}
          onLaunchDaily={(id) => {
            playEntry(id);
            if (id === 'redherring') {
              setScreen({ name: 'rhdaily' });
              return;
            }
            if (id === 'settable') {
              setScreen({ name: 'settable' });
              return;
            }
            const cw = gameById('crosswords');
            if (cw) {
              const ids = (cw.settings?.find((st) => st.id === 'puzzle')?.options ?? []).map((o) => o.id).filter((x) => x !== 'random');
              const dailyId = ids.length ? ids[(dailyNumber() - 1) % ids.length]! : 'random';
              setScreen({
                name: 'play',
                game: cw,
                round: Date.now(),
                setup: {
                  profiles: [defaultProfile(0)],
                  seats: [{ kind: 'human' }],
                  timerOn: false,
                  settings: { puzzle: dailyId },
                },
              });
            }
          }}
          onCreateRoom={onlineAvailable ? () => setScreen({ name: 'create' }) : undefined}
          onJoin={onlineAvailable ? () => setScreen({ name: 'join' }) : undefined}
          onStats={onlineAvailable ? () => setStatsOpen(true) : undefined}
        />
      )}
      {statsOpen && <StatsSheet onClose={() => setStatsOpen(false)} />}
      {screen.name === 'create' && <RoomEntry intro={screen.intro} prefillName={screen.prefillName} dash={screen.dash}
        onBack={screen.dash ? () => setScreen({ name: 'settable', dash: true }) : toLobby} onCreated={(view) => setScreen({ name: 'room', view })} onJoined={(view) => setScreen({ name: 'room', view })} />}
      {screen.name === 'join' && (screen.resume ? <JoinRoom code={screen.code} resume onBack={toLobby} onJoined={(view) => setScreen({ name: 'room', view })} /> : <RoomEntry intro={screen.intro} code={screen.code} hostName={screen.hostName} prefillName={screen.prefillName} focusJoin onBack={toLobby} onCreated={(view) => setScreen({ name: 'room', view })} onJoined={(view) => setScreen({ name: 'room', view })} />)}
      {screen.name === 'room' && <RoomScreen key={screen.view.code} initial={screen.view} onExit={toLobby} onGame={setRoomGame} />}
      {screen.name === 'setup' && (
        <Setup
          key={screen.game.id}
          game={screen.game}
          onRules={() => setRulesOpen(true)}
          onMode={(game) => setScreen({ name: 'setup', game })}
          onDaily={screen.game.id === 'hiddenlink' ? () => setScreen({ name: 'dailylink' }) : screen.game.id === 'redherring' ? () => setScreen({ name: 'rhdaily' }) : undefined}
          onEasy={screen.game.id === 'redherring' ? () => { const g = gameById('hiddenlink'); if (g) setScreen({ name: 'setup', game: g }); } : undefined}
          onBack={toLobby}
          onStart={(setup) => setScreen({ name: 'play', game: screen.game, setup, round: Date.now() })}
          onTutorial={tutorialFor(screen.game) ? () => setScreen({ name: 'tutorial', game: screen.game }) : undefined}
          onCreateRoom={
            onlineAvailable && isOnlineGame(screen.game.id)
              ? async (setup) => {
                  const id = screen.game.id;
                  if (!isOnlineGame(id)) return null;
                  if (id === 'sketch' && setup.variant === 'custom') return 'Custom words work on one screen for now. Pick a word pack to create a room.';
                  const host = setup.seats.findIndex((s) => s.kind === 'human');
                  const r = await roomCall({ action: 'create', config: roomConfig(id, setup), name: setup.profiles[host]?.name ?? 'Host', ...(id === 'sketch' ? { recent: recentSketchWords() } : {}) });
                  if (!r.ok) return r.error;
                  setScreen({ name: 'room', view: r.view });
                  return null;
                }
              : undefined
          }
        />
      )}
      {(screen.name === 'tutorial' || screen.name === 'practice' || screen.name === 'play') && (
        <GameLoader key={screen.name === 'play' ? `${screen.name}-${screen.round}` : screen.name} onExit={() => toSetup(screen.game)}>
          {screen.name === 'tutorial' &&
            tutorialFor(screen.game)?.(
              () => toSetup(screen.game),
              () => setScreen({ name: 'practice', game: screen.game }),
            )}
          {screen.name === 'practice' && practiceFor(screen.game, () => toSetup(screen.game))}
          {screen.name === 'play' && (
            <>
              <LocalPauseBar
                key={screen.round}
                profiles={screen.setup.profiles}
                humanSeats={screen.setup.seats.flatMap((s, i) => (s.kind === 'human' ? [i] : []))}
                onRestart={() => setScreen({ name: 'play', game: screen.game, setup: screen.setup, round: Date.now() })}
                onExit={() => toSetup(screen.game)}
              />
              {playFor(screen.game, screen.setup, confirmLeave('Leave this game? It will end for everyone on this screen.', screen.game.id === 'solitaire' ? toLobby : () => toSetup(screen.game)), sketchPrompts)}
            </>
          )}
        </GameLoader>
      )}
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
    case 'spades':
      return (onDone, onPractice) => <SpadesTutorial onDone={onDone} onPractice={onPractice} />;
    default:
      return null;
  }
}

function playFor(game: GameInfo, setup: SetupResult, onExit: () => void, sketchPrompts: RefObject<string[]>) {
  const common = { profiles: setup.profiles, seats: setup.seats, timerOn: setup.timerOn, turnSeconds: turnSeconds(game), onExit };
  switch (game.id) {
    case 'ultimate-ttt':
      return <UtttScreen {...common} />;
    case 'morris':
      return <MorrisScreen {...common} />;
    case 'four':
      return <FourScreen {...common} variant={fourVariant(setup.variant)} />;
    case 'stash':
      return <StashScreen {...common} />;
    case 'five-dice':
      return <FiveDiceScreen {...common} />;
    case 'solitaire':
      return <SolitaireScreen onExit={onExit} />;
    case 'ludi':
      return <LudiScreen {...common} />;
    case 'hiddenlink':
      return <HiddenLinkScreen {...common} puzzles={linkPuzzles(setup.settings?.puzzles)} />;
    case 'crosswords':
      return <CrossWordsScreen {...common} puzzle={crossPuzzle(setup.settings?.puzzle)} mode={crossMode(setup.settings?.mode)} />;
    case 'redherring':
      // One player: the solo puzzle with its archive. With computers: Table mode on this device (people play Table in a room).
      return setup.seats.length > 1 ? <RedHerringTableScreen {...common} level={redHerringLevel(setup.settings?.level)} /> : <RedHerringScreen onExit={onExit} />;
    case 'tug':
      return <TugScreen {...common} limit={tugLimit(setup.settings?.limit)} level={tugLevel(setup.settings?.level)} kinds={tugKinds(setup.settings?.kinds)} />;
    case 'clockclash':
      return <ClockClashScreen {...common} rounds={clockRounds(setup.settings?.rounds)} clock={clockBank(setup.settings?.clock)} pack={clockPack(setup.settings?.pack)} />;
    case 'thinktwice':
      return <ThinkScreen {...common} puzzles={thinkCount(setup.settings?.puzzles)} />;
    case 'riddles':
      return <RiddleScreen {...common} riddles={riddleCount(setup.settings?.riddles)} level={riddleLevel(setup.settings?.level)} />;
    case 'hangman':
      return <HangmanScreen {...common} rounds={hangmanRounds(setup.settings?.rounds)} />;
    case 'lowbattery': {
      const config = { ...common, rounds: lbRounds(setup.settings?.rounds), level: lbLevel(setup.settings?.level) };
      return setup.seats.some((seat) => seat.kind === 'computer') ? <LowBatteryRoomScreen {...config} /> : <LowBatteryScreen {...config} />;
    }
    case 'grammar':
      return <GrammarRoomScreen {...common} cards={gsCards(setup.settings?.cards)} mode={gsMode(setup.settings?.level)} />;
    case 'memoryvault':
      return <MemoryVaultScreen {...common} cards={mvCards(setup.settings?.cards)} study={mvStudy(setup.settings?.study)} />;
    case 'bingo':
      return <BingoScreen {...common} pattern={bingoPattern(setup.settings?.pattern)} daub={bingoDaub(setup.settings?.daub)} />;
    case 'dominoes':
      return <DominoScreen {...common} target={dominoTarget(setup.settings?.target)} partners={setup.settings?.partners === 'on'} />;
    case 'war':
      return <WarScreen {...common} length={warLength(setup.settings?.length)} />;
    case 'ttt':
      return <TttScreen {...common} variant={setup.variant === 'modern' ? 'modern' : 'classic'} />;
    case 'gofish':
      return <GoFishScreen {...common} />;
    case 'go':
      return <GoScreen {...common} size={Number(setup.variant ?? 9) as BoardSize} />;
    case 'cornered':
      return <CorneredScreen {...common} />;
    case 'spades':
      return <SpadesScreen {...common} settings={spadesSettings(setup.settings)} />;
    case 'sketch':
      return <SketchScreen profiles={setup.profiles} seats={setup.seats} timerOn={setup.timerOn} words={wordsFor(setup.variant ?? EVERYDAY_ID, setup.words)} theme={sketchThemeLabel(setup.variant)} promptHistory={sketchPrompts} rounds={setup.settings?.rounds} onExit={onExit} />;
    case 'checkers':
      return <CheckersScreen {...common} variant={checkersVariant(setup.variant)} />;
    case 'imposter':
      return <ImposterScreen {...common} options={imposterOptions(setup.variant, setup.settings)} />;
    case 'mystery':
      return <MysteryScreen {...common} options={mysteryOptions(setup.variant, setup.profiles.map((p) => p.name))} />;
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
    case 'spades':
      return <SpadesPractice onExit={onExit} />;
    default:
      return null;
  }
}

const PRACTICE_SETTINGS: Partial<SpadesSettings> = {};

/** Practice Spades: you and a computer partner against two Simple computers. */
function SpadesPractice({ onExit }: { onExit: () => void }) {
  const [setup] = useState(() => ({
    profiles: ['You', 'West', 'Partner', 'East'].map((name, i) => ({ ...defaultProfile(i), name })),
    seats: [
      { kind: 'human' as const },
      { kind: 'computer' as const, level: 'simple' as const },
      { kind: 'computer' as const, level: 'challenging' as const },
      { kind: 'computer' as const, level: 'simple' as const },
    ],
  }));
  return <SpadesScreen profiles={setup.profiles} seats={setup.seats} timerOn={false} turnSeconds={15} settings={PRACTICE_SETTINGS} onExit={onExit} coach />;
}

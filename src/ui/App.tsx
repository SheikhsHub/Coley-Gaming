import { useState, type JSX } from 'react';
import { gameById, turnSeconds, type GameInfo } from '../games/catalog';
import type { Variant } from '../games/checkers/rules';
import { bingoDaub, bingoPattern, linkPuzzles, riddleCount, riddleLevel, thinkCount, dominoTarget, hangmanRounds, lbRounds, lbLevel, gsCards, gsMode, mvCards, mvStudy, clockRounds, clockBank, clockPack, tugLimit, tugLevel, tugKinds, isOnlineGame, imposterOptions, mysteryOptions, spadesSettings } from '../games/options';
import { warLength } from '../games/war/rules';
import type { BoardSize } from '../games/go/rules';
import { EVERYDAY_ID, wordsFor } from '../games/sketch/words';
import type { SpadesSettings } from '../games/spades/rules';
import { onlineAvailable, roomCall } from '../online/client';
import type { SeatView } from '../online/protocol';
import { defaultProfile } from './players';
import { Lobby } from './Lobby';
import { GameLoader, UtttScreen, UtttTutorial, CheckersScreen, CheckersTutorial, MorrisScreen, LudiScreen, DominoScreen, HangmanScreen, LowBatteryScreen, GrammarScreen, MemoryVaultScreen, HiddenLinkScreen, RiddleScreen, ThinkScreen, ClockClashScreen, TugScreen, BingoScreen, WarScreen, TttScreen, FourScreen, GoFishScreen, MorrisTutorial, GoScreen, GoTutorial, SketchScreen, SketchTutorial, CorneredScreen, CorneredTutorial, SpadesScreen, ImposterScreen, MysteryScreen, SpadesTutorial } from './screens';
import { Setup, type SetupResult } from './Setup';
import { RulesSheet } from './RulesSheet';
import { StatsSheet } from './Stats';
import { JoinRoom, RoomEntry, RoomScreen, normaliseCode, roomConfig, savedRoom } from './RoomScreen';
import { isMuted, play, setMuted } from './sound';

type Screen =
  | { name: 'lobby' }
  | { name: 'setup'; game: GameInfo }
  | { name: 'tutorial'; game: GameInfo }
  | { name: 'practice'; game: GameInfo }
  | { name: 'play'; game: GameInfo; setup: SetupResult; round: number }
  | { name: 'join'; code?: string; resume?: boolean }
  | { name: 'create' }
  | { name: 'room'; view: SeatView };

/** A shared link (`/?room=CODE`) opens the join screen with the code filled in. */
function firstScreen(): Screen {
  const code = new URLSearchParams(window.location.search).get('room');
  if (!code) {
    const saved = onlineAvailable ? savedRoom() : null;
    return saved ? { name: 'join', code: saved, resume: true } : { name: 'lobby' };
  }
  window.history.replaceState(null, '', window.location.pathname);
  return { name: 'join', code: normaliseCode(code) };
}

export function App() {
  const [screen, setScreen] = useState<Screen>(firstScreen);
  const [muted, setMutedState] = useState(isMuted);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  // The game a room is on now (it can change while the room stays open).
  const [roomGame, setRoomGame] = useState<string | null>(null);
  // The game whose rules the "?" button shows, on screens where a game is in play.
  const rulesGame =
    screen.name === 'play' || screen.name === 'practice' || screen.name === 'setup'
      ? screen.game
      : screen.name === 'room'
        ? gameById(roomGame ?? screen.view.config.game)
        : undefined;
  const toSetup = (game: GameInfo) => setScreen({ name: 'setup', game });
  const toLobby = () => setScreen({ name: 'lobby' });
  // Leaving mid-game loses it, so ask first; no question once the result is showing.
  const confirmLeave = (message: string, then: () => void) => () => {
    if (document.querySelector('.result') || window.confirm(message)) then();
  };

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
      {rulesGame && (
        <button className="mute rules-btn" aria-label={`${rulesGame.name} rules and tips`} onClick={() => setRulesOpen(true)}>
          ?
        </button>
      )}
      {rulesOpen && rulesGame && <RulesSheet gameId={rulesGame.id} title={rulesGame.name} onClose={() => setRulesOpen(false)} />}
      {screen.name === 'lobby' && <Lobby onPick={toSetup} onCreateRoom={onlineAvailable ? () => setScreen({ name: 'create' }) : undefined} onJoin={onlineAvailable ? () => setScreen({ name: 'join' }) : undefined} onStats={onlineAvailable ? () => setStatsOpen(true) : undefined} />}
      {statsOpen && <StatsSheet onClose={() => setStatsOpen(false)} />}
      {screen.name === 'create' && <RoomEntry onBack={toLobby} onCreated={(view) => setScreen({ name: 'room', view })} onJoined={(view) => setScreen({ name: 'room', view })} />}
      {screen.name === 'join' && (screen.resume ? <JoinRoom code={screen.code} resume onBack={toLobby} onJoined={(view) => setScreen({ name: 'room', view })} /> : <RoomEntry code={screen.code} onBack={toLobby} onCreated={(view) => setScreen({ name: 'room', view })} onJoined={(view) => setScreen({ name: 'room', view })} />)}
      {screen.name === 'room' && <RoomScreen key={screen.view.code} initial={screen.view} onExit={toLobby} onGame={setRoomGame} />}
      {screen.name === 'setup' && (
        <Setup
          game={screen.game}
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
                  const r = await roomCall({ action: 'create', config: roomConfig(id, setup), name: setup.profiles[host]?.name ?? 'Host' });
                  if (!r.ok) return r.error;
                  setScreen({ name: 'room', view: r.view });
                  return null;
                }
              : undefined
          }
        />
      )}
      {(screen.name === 'tutorial' || screen.name === 'practice' || screen.name === 'play') && (
        <GameLoader key={screen.name} onExit={() => toSetup(screen.game)}>
          {screen.name === 'tutorial' &&
            tutorialFor(screen.game)?.(
              () => toSetup(screen.game),
              () => setScreen({ name: 'practice', game: screen.game }),
            )}
          {screen.name === 'practice' && practiceFor(screen.game, () => toSetup(screen.game))}
          {screen.name === 'play' && playFor(screen.game, screen.setup, confirmLeave('Leave this game? It will end for everyone on this screen.', () => toSetup(screen.game)))}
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

function playFor(game: GameInfo, setup: SetupResult, onExit: () => void) {
  const common = { profiles: setup.profiles, seats: setup.seats, timerOn: setup.timerOn, turnSeconds: turnSeconds(game), onExit };
  switch (game.id) {
    case 'ultimate-ttt':
      return <UtttScreen {...common} />;
    case 'morris':
      return <MorrisScreen {...common} />;
    case 'four':
      return <FourScreen {...common} />;
    case 'ludi':
      return <LudiScreen {...common} />;
    case 'hiddenlink':
      return <HiddenLinkScreen {...common} puzzles={linkPuzzles(setup.settings?.puzzles)} />;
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
    case 'lowbattery':
      return <LowBatteryScreen {...common} rounds={lbRounds(setup.settings?.rounds)} level={lbLevel(setup.settings?.level)} />;
    case 'grammar':
      return <GrammarScreen {...common} cards={gsCards(setup.settings?.cards)} mode={gsMode(setup.settings?.level)} />;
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
      return <SketchScreen profiles={setup.profiles} seats={setup.seats} timerOn={setup.timerOn} words={wordsFor(setup.variant ?? EVERYDAY_ID, setup.words)} onExit={onExit} />;
    case 'checkers':
      return <CheckersScreen {...common} variant={(setup.variant ?? 'classic') as Variant} />;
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

import { useState, type JSX } from 'react';
import { gameById, turnSeconds, type GameInfo } from '../games/catalog';
import { UtttScreen } from '../games/uttt/UtttScreen';
import { UtttTutorial } from '../games/uttt/Tutorial';
import { CheckersScreen } from '../games/checkers/CheckersScreen';
import { CheckersTutorial } from '../games/checkers/Tutorial';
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
import { MorrisTutorial } from '../games/morris/Tutorial';
import { GoScreen } from '../games/go/GoScreen';
import { GoTutorial } from '../games/go/Tutorial';
import type { BoardSize } from '../games/go/rules';
import { SketchScreen } from '../games/sketch/SketchScreen';
import { SketchTutorial } from '../games/sketch/Tutorial';
import { wordsFor } from '../games/sketch/words';
import { CorneredScreen } from '../games/cornered/CorneredScreen';
import { CorneredTutorial } from '../games/cornered/Tutorial';
import { SpadesScreen } from '../games/spades/SpadesScreen';
import { ImposterScreen } from '../games/imposter/ImposterScreen';
import { MysteryScreen } from '../games/mystery/MysteryScreen';
import { SpadesTutorial } from '../games/spades/Tutorial';
import type { SpadesSettings } from '../games/spades/rules';
import { onlineAvailable, roomCall } from '../online/client';
import type { SeatView } from '../online/protocol';
import { imposterOptions, isOnlineGame, mysteryOptions, spadesSettings } from '../online/registry';
import { defaultProfile } from './players';
import { Lobby } from './Lobby';
import { Setup, type SetupResult } from './Setup';
import { RulesSheet } from './RulesSheet';
import { StatsSheet } from './Stats';
import { JoinRoom, RoomScreen, normaliseCode, roomConfig, savedRoom } from './RoomScreen';
import { isMuted, play, setMuted } from './sound';

type Screen =
  | { name: 'lobby' }
  | { name: 'setup'; game: GameInfo }
  | { name: 'tutorial'; game: GameInfo }
  | { name: 'practice'; game: GameInfo }
  | { name: 'play'; game: GameInfo; setup: SetupResult; round: number }
  | { name: 'join'; code?: string; resume?: boolean }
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
      {screen.name === 'lobby' && <Lobby onPick={toSetup} onJoin={onlineAvailable ? () => setScreen({ name: 'join' }) : undefined} onStats={onlineAvailable ? () => setStatsOpen(true) : undefined} />}
      {statsOpen && <StatsSheet onClose={() => setStatsOpen(false)} />}
      {screen.name === 'join' && <JoinRoom code={screen.code} resume={screen.resume} onBack={toLobby} onJoined={(view) => setScreen({ name: 'room', view })} />}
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
      {screen.name === 'tutorial' &&
        tutorialFor(screen.game)?.(
          () => toSetup(screen.game),
          () => setScreen({ name: 'practice', game: screen.game }),
        )}
      {screen.name === 'practice' && practiceFor(screen.game, () => toSetup(screen.game))}
      {screen.name === 'play' && playFor(screen.game, screen.setup, confirmLeave('Leave this game? It will end for everyone on this screen.', () => toSetup(screen.game)))}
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
    case 'auction':
      return <AuctionScreen {...common} lots={auctionLots(setup.settings?.lots)} pack={auctionPack(setup.settings?.pack)} level={auctionLevel(setup.settings?.level)} />;
    case 'feud':
      return <FeudScreen {...common} rounds={feudRounds(setup.settings?.rounds)} era={feudEra(setup.settings?.era)} level={feudLevel(setup.settings?.level)} />;
    case 'bluff':
      return <BluffScreen {...common} rounds={bluffRounds(setup.settings?.rounds)} level={bluffLevel(setup.settings?.level)} />;
    case 'timeline':
      return <TimelineScreen {...common} turns={timelineTurns(setup.settings?.turns)} era={capsuleEra(setup.settings?.era)} />;
    case 'hiddenlink':
      return <HiddenLinkScreen {...common} puzzles={linkPuzzles(setup.settings?.puzzles)} />;
    case 'bidprove':
      return <BidProveScreen {...common} rounds={bidRounds(setup.settings?.rounds)} />;
    case 'tug':
      return <TugScreen {...common} limit={tugLimit(setup.settings?.limit)} level={tugLevel(setup.settings?.level)} kinds={tugKinds(setup.settings?.kinds)} />;
    case 'pixel':
      return <PixelScreen {...common} pictures={pixelCount(setup.settings?.pictures)} cat={pixelCat(setup.settings?.cat)} />;
    case 'clockclash':
      return <ClockClashScreen {...common} rounds={clockRounds(setup.settings?.rounds)} clock={clockBank(setup.settings?.clock)} pack={clockPack(setup.settings?.pack)} />;
    case 'riddles':
      return <RiddleScreen {...common} riddles={riddleCount(setup.settings?.riddles)} level={riddleLevel(setup.settings?.level)} />;
    case 'timecapsule':
      return <TimeCapsuleScreen {...common} events={capsuleEvents(setup.settings?.events)} era={capsuleEra(setup.settings?.era)} />;
    case 'factfib':
      return <FactFibScreen {...common} cards={factFibCards(setup.settings?.cards)} />;
    case 'hangman':
      return <HangmanScreen {...common} rounds={hangmanRounds(setup.settings?.rounds)} />;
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
      return <SketchScreen profiles={setup.profiles} seats={setup.seats} timerOn={setup.timerOn} words={wordsFor(setup.variant ?? 'mix', setup.words)} onExit={onExit} />;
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

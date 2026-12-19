/**
 * Game screens load on demand: the lobby ships without them, and each game's
 * code (rules, art, word and puzzle banks) downloads when it is opened.
 * `GameLoader` shows a calm loading line and a retry if the download fails.
 */
import { Component, Suspense, lazy, type ReactNode } from 'react';

export const DashRoomScreen = lazy(() => import('../games/settable/DashScreen').then((m) => ({ default: m.DashRoomScreen })));
export const StashScreen = lazy(() => import('../games/stash/StashScreen').then((m) => ({ default: m.StashScreen })));
export const FiveDiceScreen = lazy(() => import('../games/fivedice/FiveDiceScreen').then((m) => ({ default: m.FiveDiceScreen })));
export const SolitaireScreen = lazy(() => import('../games/solitaire/SolitaireScreen').then((m) => ({ default: m.SolitaireScreen })));
export const BingoScreen = lazy(() => import('../games/bingo/BingoScreen').then((m) => ({ default: m.BingoScreen })));
export const CheckersScreen = lazy(() => import('../games/checkers/CheckersScreen').then((m) => ({ default: m.CheckersScreen })));
export const CheckersTutorial = lazy(() => import('../games/checkers/Tutorial').then((m) => ({ default: m.CheckersTutorial })));
export const ClockClashScreen = lazy(() => import('../games/clockclash/ClockClashScreen').then((m) => ({ default: m.ClockClashScreen })));
export const CorneredScreen = lazy(() => import('../games/cornered/CorneredScreen').then((m) => ({ default: m.CorneredScreen })));
export const CorneredTutorial = lazy(() => import('../games/cornered/Tutorial').then((m) => ({ default: m.CorneredTutorial })));
export const DominoScreen = lazy(() => import('../games/dominoes/DominoScreen').then((m) => ({ default: m.DominoScreen })));
export const ChessScreen = lazy(() => import('../games/chess/ChessScreen').then((m) => ({ default: m.ChessScreen })));
export const FourScreen = lazy(() => import('../games/four/FourScreen').then((m) => ({ default: m.FourScreen })));
export const GoScreen = lazy(() => import('../games/go/GoScreen').then((m) => ({ default: m.GoScreen })));
export const GoTutorial = lazy(() => import('../games/go/Tutorial').then((m) => ({ default: m.GoTutorial })));
export const GoFishScreen = lazy(() => import('../games/gofish/GoFishScreen').then((m) => ({ default: m.GoFishScreen })));
export const MemoryVaultScreen = lazy(() => import('../games/memoryvault/MemoryVaultScreen').then((m) => ({ default: m.MemoryVaultScreen })));
export const LowBatteryRoomScreen = lazy(() => import('../games/lowbattery/LowBatteryRoomScreen').then((m) => ({ default: m.LowBatteryRoomScreen })));
export const GrammarRoomScreen = lazy(() => import('../games/grammar/GrammarRoomScreen').then((m) => ({ default: m.GrammarRoomScreen })));
export const MemoryVaultRoomScreen = lazy(() => import('../games/memoryvault/MemoryVaultRoomScreen').then((m) => ({ default: m.MemoryVaultRoomScreen })));
export const LowBatteryScreen = lazy(() => import('../games/lowbattery/LowBatteryScreen').then((m) => ({ default: m.LowBatteryScreen })));
export const HangmanScreen = lazy(() => import('../games/hangman/HangmanScreen').then((m) => ({ default: m.HangmanScreen })));
export const RedHerringTableScreen = lazy(() => import('../games/redherring/RedHerringTableScreen').then((m) => ({ default: m.RedHerringTableScreen })));
export const RedHerringScreen = lazy(() => import('../games/redherring/RedHerringScreen').then((m) => ({ default: m.RedHerringScreen })));
export const CrossWordsScreen = lazy(() => import('../games/crosswords/CrossWordsScreen').then((m) => ({ default: m.CrossWordsScreen })));
export const HiddenLinkScreen = lazy(() => import('../games/hiddenlink/HiddenLinkScreen').then((m) => ({ default: m.HiddenLinkScreen })));
export const ImposterScreen = lazy(() => import('../games/imposter/ImposterScreen').then((m) => ({ default: m.ImposterScreen })));
export const LudiScreen = lazy(() => import('../games/ludi/LudiScreen').then((m) => ({ default: m.LudiScreen })));
export const MorrisScreen = lazy(() => import('../games/morris/MorrisScreen').then((m) => ({ default: m.MorrisScreen })));
export const MorrisTutorial = lazy(() => import('../games/morris/Tutorial').then((m) => ({ default: m.MorrisTutorial })));
export const MysteryScreen = lazy(() => import('../games/mystery/MysteryScreen').then((m) => ({ default: m.MysteryScreen })));
export const RiddleScreen = lazy(() => import('../games/riddles/RiddleScreen').then((m) => ({ default: m.RiddleScreen })));
export const SketchRoomScreen = lazy(() => import('../games/sketch/SketchRoomScreen').then((m) => ({ default: m.SketchRoomScreen })));
export const SketchScreen = lazy(() => import('../games/sketch/SketchScreen').then((m) => ({ default: m.SketchScreen })));
export const SketchTutorial = lazy(() => import('../games/sketch/Tutorial').then((m) => ({ default: m.SketchTutorial })));
export const SpadesScreen = lazy(() => import('../games/spades/SpadesScreen').then((m) => ({ default: m.SpadesScreen })));
export const SpadesTutorial = lazy(() => import('../games/spades/Tutorial').then((m) => ({ default: m.SpadesTutorial })));
export const ThinkScreen = lazy(() => import('../games/thinktwice/ThinkScreen').then((m) => ({ default: m.ThinkScreen })));
export const TttScreen = lazy(() => import('../games/ttt/TttScreen').then((m) => ({ default: m.TttScreen })));
export const TugScreen = lazy(() => import('../games/tug/TugScreen').then((m) => ({ default: m.TugScreen })));
export const UtttTutorial = lazy(() => import('../games/uttt/Tutorial').then((m) => ({ default: m.UtttTutorial })));
export const UtttScreen = lazy(() => import('../games/uttt/UtttScreen').then((m) => ({ default: m.UtttScreen })));
export const WarScreen = lazy(() => import('../games/war/WarScreen').then((m) => ({ default: m.WarScreen })));

/** Catches a failed screen download (offline, new deploy) and offers a retry. */
class LoadBoundary extends Component<{ children: ReactNode; onExit: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="setup load-state" role="alert">
        <h1>That game didn’t load</h1>
        <p className="note">Check the connection, then try again.</p>
        <div className="actions">
          <button className="secondary" onClick={this.props.onExit}>
            Back
          </button>
          <button className="primary" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </main>
    );
  }
}

export function GameLoader({ children, onExit }: { children: ReactNode; onExit: () => void }) {
  return (
    <LoadBoundary onExit={onExit}>
      <Suspense
        fallback={
          <main className="setup load-state" aria-busy="true">
            <p className="note" role="status">
              Loading the game…
            </p>
          </main>
        }
      >
        {children}
      </Suspense>
    </LoadBoundary>
  );
}

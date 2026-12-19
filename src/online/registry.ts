import { fiveRules } from '../games/fivedice/rules';
import { stashRules } from '../games/stash/rules';
/**
 * Per-game facts the room server needs: the rules, how to build options from
 * the host's setup, and what each seat may see.
 *
 * `redact` is the security boundary for hidden information. Anything it
 * leaves in a view reaches that player's browser.
 */
import type { GameEvent, GameRules, Seat } from '../engine/types';
import { utttRules, type UtttState } from '../games/uttt/rules';
import { checkersRules, checkersVariant, type CheckersState } from '../games/checkers/rules';
import { chessRules } from '../games/chess/rules';
import { morrisRules } from '../games/morris/rules';
import { fourRules, fourVariant } from '../games/four/rules';
import { tttRules } from '../games/ttt/rules';
import { ludiPause, ludiRules } from '../games/ludi/rules';
import { hiddenLinkRules } from '../games/hiddenlink/rules';
import { crossWordsRules, redactCross, type CrossState } from '../games/crosswords/rules';
import { redHerringTableRules, redactTable, type TableState } from '../games/redherring/table';
import { riddleRules } from '../games/riddles/rules';
import { thinkRules } from '../games/thinktwice/rules';
import { tugRules } from '../games/tug/rules';
import { clockRules } from '../games/clockclash/rules';
import { lowBatteryRoomRules, redactLowBattery, type LbRoomState } from '../games/lowbattery/room';
import { grammarRoomRules, redactGrammar, type GsRoomState } from '../games/grammar/room';
import { memoryVaultRoomRules, redactMemoryVault, type MvRoomState } from '../games/memoryvault/room';
import { hangmanRules, redactHangman, type HangmanState } from '../games/hangman/rules';
import { bingoRules } from '../games/bingo/rules';
import { dominoRules, redactDominoes, type DominoState } from '../games/dominoes/rules';
import { redactWar, warDealPause, warLength, warRules, type WarState } from '../games/war/rules';
import { goFishRules, redactGoFish, type GoFishState } from '../games/gofish/rules';
import { goRules, type BoardSize } from '../games/go/rules';
import { corneredRules } from '../games/cornered/rules';
import { spadesRules, type SpadesState } from '../games/spades/rules';
import { imposterRules, redactImposter, type ImposterState } from '../games/imposter/rules';
import { mysteryRules, redactMystery, type MysteryState } from '../games/mystery/rules';
import { redactSketch, sketchRoomOptions, sketchRoomRules, type SketchRoomState } from '../games/sketch/room';
import { dashRoomRules, dashView, type DashRace } from '../games/settable/dashRules';
import type { OnlineGameId, RoomConfig } from './protocol';

export interface OnlineGame {
  // The registry holds every game's rules; the state type differs per game.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rules: GameRules<any, any, any>;
  turnSeconds: number;
  options(config: RoomConfig): unknown;
  /** The game as `seat` may see it (null = someone not seated). Must not mutate. */
  redact(state: unknown, seat: Seat | null, over: boolean): unknown;
  /** Hidden map to lock with the fair-play code, if the game has one. */
  hiddenMap?(state: unknown): number[];
  /** Milliseconds to wait (no computer moves, timer paused) after these events. */
  pauseAfter?(events: GameEvent[]): number;
  /** People only: rooms with computer seats are refused. */
  humansOnly?: boolean;
  /** Several players act at once: moves are accepted on any version and checked by the rules. */
  concurrent?: boolean;
  /** A shared screen may join as the table: it gets `redact(state, null)` and never plays. */
  tableView?: boolean;
}


export const HIDDEN_CARD = '??';

const same = (state: unknown) => state;

export const ONLINE_GAMES: Record<OnlineGameId, OnlineGame> = {
  settable: {
    rules: dashRoomRules,
    turnSeconds: 60,
    options: () => ({}),
    redact: (state, seat) => dashView(state as DashRace, seat),
    humansOnly: true,
    concurrent: true,
  },
  stash: { rules: stashRules, turnSeconds: 15, options: () => ({}), redact: same },
  'five-dice': { rules: fiveRules, turnSeconds: 30, options: () => ({}), redact: same },
  spades: {
    rules: spadesRules,
    turnSeconds: 15,
    // The server never takes a seed or dealer from a browser.
    options: (c) => ({ settings: spadesSettings(c.settings) }),
    redact: (state, seat) => {
      const s = state as SpadesState;
      return {
        ...s,
        seed: 0,
        hands: s.hands.map((h, i) => (i === seat ? h : h.map(() => HIDDEN_CARD))),
      } satisfies SpadesState;
    },
    tableView: true,
    pauseAfter: (events) => (events.some((e) => e.kind === 'hand') ? 8000 : events.some((e) => e.kind === 'trick') ? 1500 : 0),
  },
  'ultimate-ttt': {
    rules: utttRules,
    turnSeconds: 15,
    options: () => ({}),
    redact: (state, _seat, over) => {
      const s = state as UtttState;
      // Keep only mines already set off (public knowledge); untriggered ones stay on the server.
      return over ? s : ({ ...s, mines: [], mineMap: s.mineMap.filter((c) => !s.mines.includes(c)) } satisfies UtttState);
    },
    hiddenMap: (state) => (state as UtttState).mineMap,
  },
  checkers: {
    rules: checkersRules,
    turnSeconds: 15,
    options: (c) => ({ variant: checkersVariant(c.variant) }),
    // Each player sees only their own mines until the game is over.
    redact: (state, seat, over) => {
      const s = state as CheckersState;
      if (over) return s;
      const own = (m: number[][]) => m.map((x, i) => (i === seat ? x : []));
      // Keep how many the other player has planted, so the screen can say who is still planting.
      const planted = s.planted.map((x, i) => (i === seat ? x : x.map(() => -1)));
      return { ...s, mines: own(s.mines), planted } satisfies CheckersState;
    },
    // Both players plant at the same time; the rules check every move against the live state.
    concurrent: true,
  },
  chess: {
    rules: chessRules,
    turnSeconds: 15,
    // The game's own clocks set every deadline.
    options: (c) => ({ mode: chessMode(c.variant), minutes: chessMinutes(c.settings?.minutes), computers: c.seats.map((s) => s !== 'remote') }),
    redact: same,
    // Colour picks and clock taps are checked by the rules, so a stale version never blocks them.
    concurrent: true,
  },
  morris: { rules: morrisRules, turnSeconds: 15, options: () => ({}), redact: same },
  four: { rules: fourRules, turnSeconds: 15, options: (c) => ({ variant: fourVariant(c.variant) }), redact: same },
  ludi: { rules: ludiRules, turnSeconds: 15, options: () => ({}), redact: same, pauseAfter: ludiPause },
  hiddenlink: {
    rules: hiddenLinkRules,
    turnSeconds: 90,
    options: (c) => ({ puzzles: linkPuzzles(c.settings?.puzzles) }),
    redact: same,
    // Everyone hunts at once.
    concurrent: true,
    pauseAfter: (events) => (events.some((e) => e.kind === 'done') ? 5000 : 0),
  },
  redherring: {
    rules: redHerringTableRules,
    turnSeconds: 90,
    options: (c) => ({ level: redHerringLevel(c.settings?.level) }),
    // Each phone sees its own board; others show only Links solved and Assumptions left.
    redact: (state, seat, over) => redactTable(state as TableState, seat, over),
    // Everyone plays their own board at once.
    concurrent: true,
  },
  crosswords: {
    rules: crossWordsRules,
    turnSeconds: 120,
    options: (c) => ({ puzzle: crossPuzzle(c.settings?.puzzle), mode: crossMode(c.settings?.mode) }),
    redact: (state, seat, over) => redactCross(state as CrossState, seat, over),
    // Everyone races on the same grid (or on their own private copy in Head-to-Head).
    concurrent: true,
  },
  tug: {
    rules: tugRules,
    turnSeconds: 20,
    options: (c) => ({ limit: tugLimit(c.settings?.limit), level: tugLevel(c.settings?.level), kinds: tugKinds(c.settings?.kinds) }),
    redact: same,
    // Both players race on the same puzzle.
    concurrent: true,
    pauseAfter: (events) => (events.some((e) => e.kind === 'solved') ? 2500 : 0),
  },
  clockclash: {
    rules: clockRules,
    // The game's own time bank sets each turn's length.
    turnSeconds: 30,
    options: (c) => ({ rounds: clockRounds(c.settings?.rounds), clock: clockBank(c.settings?.clock), pack: clockPack(c.settings?.pack) }),
    redact: same,
    pauseAfter: (events) => (events.some((e) => e.kind === 'round') ? 3500 : 0),
  },
  lowbattery: {
    rules: lowBatteryRoomRules,
    turnSeconds: 15,
    options: (c) => ({ level: lbLevel(c.settings?.level), rounds: lbRounds(c.settings?.rounds), names: c.profiles.map((p) => p.name), computerSeats: c.seats.flatMap((seat, i) => seat === 'remote' ? [] : [i]) }),
    // The phrase stays on the server until it is solved or the phone dies.
    redact: (state) => redactLowBattery(state as LbRoomState),
    // Anyone may buzz on anyone's turn.
    concurrent: true,
  },
  grammar: {
    rules: grammarRoomRules,
    turnSeconds: 25,
    options: (c) => ({ cap: gsCards(c.settings?.cards), mode: gsMode(c.settings?.level ?? '2'), names: c.profiles.map((p) => p.name), computerSeats: c.seats.flatMap((seat, i) => seat === 'remote' ? [] : [i]) }),
    // The answer stays on the server until the result.
    redact: (state) => redactGrammar(state as GsRoomState),
    // Anyone may buzz, Double Down or set their level at once.
    concurrent: true,
  },
  memoryvault: {
    rules: memoryVaultRoomRules,
    turnSeconds: 20,
    options: (c) => ({ cards: mvCards(c.settings?.cards), study: mvStudy(c.settings?.study) }),
    // The answer stays on the server until the reveal.
    redact: (state) => redactMemoryVault(state as MvRoomState),
    humansOnly: true,
    // Anyone still in may buzz.
    concurrent: true,
  },
  riddles: {
    rules: riddleRules,
    turnSeconds: 15,
    options: (c) => ({ riddles: riddleCount(c.settings?.riddles), level: riddleLevel(c.settings?.level) }),
    redact: same,
    // Anyone can answer at any time.
    concurrent: true,
    pauseAfter: (events) => (events.some((e) => e.kind === 'solved') ? 4000 : 0),
  },
  thinktwice: {
    rules: thinkRules,
    turnSeconds: 25,
    options: (c) => ({ puzzles: thinkCount(c.settings?.puzzles) }),
    redact: same,
    // Anyone can answer at any time.
    concurrent: true,
    pauseAfter: (events) => (events.some((e) => e.kind === 'solved') ? 5000 : 0),
  },
  hangman: {
    rules: hangmanRules,
    turnSeconds: 30,
    options: (c) => ({ rounds: hangmanRounds(c.settings?.rounds) }),
    // The word stays blank to everyone until its round ends.
    redact: (state, _seat, over) => redactHangman(state as HangmanState, over),
    pauseAfter: (events) => (events.some((e) => e.kind === 'round') ? 2500 : 0),
  },
  bingo: {
    rules: bingoRules,
    turnSeconds: 10,
    options: (c) => ({ pattern: bingoPattern(c.settings?.pattern), daub: bingoDaub(c.settings?.daub) }),
    redact: same,
    // Marking it yourself, anyone may call Bingo at any time; calls carry the ball count.
    concurrent: true,
  },
  dominoes: {
    rules: dominoRules,
    turnSeconds: 20,
    options: (c) => ({ target: dominoTarget(c.settings?.target), partners: c.settings?.partners === 'on' }),
    // Each seat sees only its own tiles; other hands and the boneyard are backs.
    redact: (state, seat) => redactDominoes(state as DominoState, seat, HIDDEN_CARD),
    pauseAfter: (events) => (events.some((e) => e.kind === 'hand') ? 3500 : 0),
  },
  war: {
    rules: warRules,
    turnSeconds: 10,
    options: (c) => ({ length: warLength(c.settings?.length) }),
    // Pile order and face-down war cards stay on the server.
    redact: (state) => redactWar(state as WarState, HIDDEN_CARD),
    pauseAfter: (events) => {
      if (events.some((event) => event.kind === 'battle')) return 1400;
      const war = events.find((event) => event.kind === 'war') as { seats?: number[] } | undefined;
      return war ? warDealPause(war.seats?.length ?? 2) : 0;
    },
  },
  // Classic needs exactly two seats; the rules switch more players to Modern.
  ttt: { rules: tttRules, turnSeconds: 15, options: (c) => ({ variant: c.variant === 'modern' ? 'modern' : 'classic' }), redact: same },
  gofish: {
    rules: goFishRules,
    turnSeconds: 20,
    options: () => ({}),
    // Each seat sees only its own hand; other hands and the pond are card backs.
    redact: (state, seat) => redactGoFish(state as GoFishState, seat, HIDDEN_CARD),
    pauseAfter: (events) => (events.some((e) => e.kind === 'fish' || e.kind === 'give') ? 1200 : 0),
  },
  go: {
    rules: goRules,
    turnSeconds: 30,
    options: (c) => ({ size: ([9, 13, 19].includes(Number(c.variant)) ? Number(c.variant) : 9) as BoardSize }),
    redact: same,
  },
  cornered: { rules: corneredRules, turnSeconds: 15, options: (c) => ({ players: c.seats.length }), redact: same },
  imposter: {
    rules: imposterRules,
    turnSeconds: 40,
    options: (c) => imposterOptions(c.variant, c.settings),
    redact: (state, seat) => redactImposter(state as ImposterState, seat),
    // Give everyone time to read the reveal before the next round's timer starts.
    pauseAfter: (events) => (events.some((e) => e.kind === 'unmasked') ? 2500 : 0),
  },
  sketch: {
    rules: sketchRoomRules,
    turnSeconds: 63.6,
    options: (c) => sketchRoomOptions(c.variant, undefined, c.settings?.rounds),
    redact: (state, seat) => redactSketch(state as SketchRoomState, seat),
    humansOnly: true,
    concurrent: true,
  },
  mystery: {
    rules: mysteryRules,
    turnSeconds: 60,
    options: (c) => mysteryOptions(c.variant, c.profiles.map((p) => p.name)),
    redact: (state, seat) => redactMystery(state as MysteryState, seat),
    // Let everyone read the morning news and the verdict before the clock runs.
    pauseAfter: (events) => (events.some((e) => e.kind === 'dawn') ? 3000 : 0),
  },
};





export {
  chessMinutes, chessMode, linkPuzzles, riddleCount, riddleLevel, thinkCount, tugLimit, tugLevel, tugKinds, clockRounds, clockBank, clockPack,
  hangmanRounds, bingoDaub, bingoPattern, dominoTarget, isOnlineGame, spadesSettings, mysteryOptions, imposterOptions,
} from '../games/options';
import {
  chessMinutes, chessMode, crossMode, crossPuzzle, redHerringLevel, linkPuzzles, riddleCount, riddleLevel, thinkCount, tugLimit, tugLevel, tugKinds, clockRounds, clockBank, clockPack,
  hangmanRounds, bingoDaub, bingoPattern, dominoTarget, spadesSettings, mysteryOptions, imposterOptions, lbLevel, lbRounds, mvCards, mvStudy, gsCards, gsMode,
} from '../games/options';

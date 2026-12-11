/**
 * Per-game facts the room server needs: the rules, how to build options from
 * the host's setup, and what each seat may see.
 *
 * `redact` is the security boundary for hidden information. Anything it
 * leaves in a view reaches that player's browser.
 */
import type { GameEvent, GameRules, Seat } from '../engine/types';
import { utttRules, type UtttState } from '../games/uttt/rules';
import { checkersRules, type CheckersState, type Variant } from '../games/checkers/rules';
import { morrisRules } from '../games/morris/rules';
import { fourRules } from '../games/four/rules';
import { tttRules } from '../games/ttt/rules';
import { ludiRules } from '../games/ludi/rules';
import { PUZZLE_COUNTS, hiddenLinkRules } from '../games/hiddenlink/rules';
import { ROUND_OPTIONS as BID_ROUNDS, bidProveRules, redactBidProve, type BidProveState } from '../games/bidprove/rules';
import { LEVELS, RIDDLE_COUNTS, riddleRules, type RiddleLevel } from '../games/riddles/rules';
import { KINDS as TUG_KINDS, LEVELS as TUG_LEVELS, LIMIT_OPTIONS as TUG_LIMITS, tugRules, type TugKinds, type TugLevel } from '../games/tug/rules';
import { CAT_CHOICES as PIXEL_CHOICES, PICTURE_COUNTS, pixelRules, type PixelCat } from '../games/pixel/rules';
import { CLOCK_OPTIONS, PACK_CHOICES, ROUND_OPTIONS as CLOCK_ROUNDS, clockRules, type PackChoice } from '../games/clockclash/rules';
import { hangmanRules, redactHangman, ROUND_OPTIONS, type HangmanState } from '../games/hangman/rules';
import { bingoRules, DAUBS, PATTERNS, type BingoPattern, type Daub } from '../games/bingo/rules';
import { TARGETS, dominoRules, redactDominoes, type DominoState } from '../games/dominoes/rules';
import { redactWar, warLength, warRules, type WarState } from '../games/war/rules';
import { goFishRules, redactGoFish, type GoFishState } from '../games/gofish/rules';
import { goRules, type BoardSize } from '../games/go/rules';
import { corneredRules } from '../games/cornered/rules';
import { spadesRules, type SpadesSettings, type SpadesState } from '../games/spades/rules';
import { ART_ID, PACK_OPTIONS, imposterRules, redactImposter, type ImposterOptions, type ImposterState } from '../games/imposter/rules';
import { mysteryRules, redactMystery, type MysteryOptions, type MysteryState } from '../games/mystery/rules';
import { CASE_OPTIONS } from '../games/mystery/cases';
import { redactSketch, sketchRoomOptions, sketchRoomRules, type SketchRoomState } from '../games/sketch/room';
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
}

export function spadesSettings(raw: Record<string, string> = {}): Partial<SpadesSettings> {
  const removed = ['CH', 'CD', 'HD'].includes(raw.removed ?? '') ? (raw.removed as SpadesSettings['removed']) : 'CH';
  return {
    removed,
    bagPenalty: raw.bagPenalty === '0' ? 0 : 100,
    target: raw.target === '300' ? 300 : 500,
  };
}

export const HIDDEN_CARD = '??';

const same = (state: unknown) => state;

export const ONLINE_GAMES: Record<OnlineGameId, OnlineGame> = {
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
    options: (c) => ({ variant: (c.variant === 'modern' ? 'modern' : 'classic') as Variant }),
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
  morris: { rules: morrisRules, turnSeconds: 15, options: () => ({}), redact: same },
  four: { rules: fourRules, turnSeconds: 15, options: () => ({}), redact: same },
  ludi: { rules: ludiRules, turnSeconds: 15, options: () => ({}), redact: same },
  hiddenlink: {
    rules: hiddenLinkRules,
    turnSeconds: 90,
    options: (c) => ({ puzzles: linkPuzzles(c.settings?.puzzles) }),
    redact: same,
    // Everyone hunts at once.
    concurrent: true,
    pauseAfter: (events) => (events.some((e) => e.kind === 'done') ? 5000 : 0),
  },
  bidprove: {
    rules: bidProveRules,
    turnSeconds: 45,
    options: (c) => ({ rounds: bidRounds(c.settings?.rounds) }),
    // Bids stay secret until everyone has bid.
    redact: (state, seat, over) => redactBidProve(state as BidProveState, seat, over),
    concurrent: true,
    pauseAfter: (events) => (events.some((e) => e.kind === 'settled') ? 5000 : 0),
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
  pixel: {
    rules: pixelRules,
    turnSeconds: 8,
    options: (c) => ({ pictures: pixelCount(c.settings?.pictures), cat: pixelCat(c.settings?.cat) }),
    redact: same,
    // Anyone can answer at any time.
    concurrent: true,
    pauseAfter: (events) => (events.some((e) => e.kind === 'solved') ? 3500 : 0),
  },
  clockclash: {
    rules: clockRules,
    // The game's own time bank sets each turn's length.
    turnSeconds: 30,
    options: (c) => ({ rounds: clockRounds(c.settings?.rounds), clock: clockBank(c.settings?.clock), pack: clockPack(c.settings?.pack) }),
    redact: same,
    pauseAfter: (events) => (events.some((e) => e.kind === 'round') ? 3500 : 0),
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
    pauseAfter: (events) => (events.some((e) => e.kind === 'battle') ? 1400 : events.some((e) => e.kind === 'war') ? 1200 : 0),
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
    turnSeconds: 60,
    options: (c) => sketchRoomOptions(c.variant),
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

/** Murder Mystery options from the host's setup; unknown cases become a random one. */
export function mysteryOptions(variant: string | undefined, names: string[] = []): MysteryOptions {
  return { caseId: CASE_OPTIONS.some((c) => c.id === variant) ? variant : 'random', names: names.map((n) => String(n).slice(0, 40)) };
}

/** Imposter options from the host's setup; unknown values fall back to the defaults. */
export function imposterOptions(variant: string | undefined, settings: Record<string, string> = {}): ImposterOptions {
  return { pack: PACK_OPTIONS.some((p) => p.id === variant) ? variant : ART_ID, rounds: settings.rounds === '3' ? '3' : 'each' };
}



/** Puzzles in a Hidden Link game; unknown values become 6. */
export function linkPuzzles(raw: unknown): number {
  const n = Number(raw);
  return (PUZZLE_COUNTS as readonly number[]).includes(n) ? n : 6;
}

/** Topics in a Bid & Prove game; unknown values become 5. */
export function bidRounds(raw: unknown): number {
  const n = Number(raw);
  return (BID_ROUNDS as readonly number[]).includes(n) ? n : 5;
}

/** Riddles in a Riddle Me This game; unknown values become 8. */
export function riddleCount(raw: unknown): number {
  const n = Number(raw);
  return (RIDDLE_COUNTS as readonly number[]).includes(n) ? n : 8;
}

/** Tug of War puzzle limit; unknown values become 15. */
export function tugLimit(raw: unknown): number {
  const n = Number(raw);
  return (TUG_LIMITS as readonly number[]).includes(n) ? n : 15;
}

/** Tug of War level; unknown values become Mixed. */
export function tugLevel(raw: unknown): TugLevel {
  return (TUG_LEVELS as readonly unknown[]).includes(raw) ? (raw as TugLevel) : 'mixed';
}

/** Tug of War puzzle kinds; unknown values become All. */
export function tugKinds(raw: unknown): TugKinds {
  return (TUG_KINDS as readonly unknown[]).includes(raw) ? (raw as TugKinds) : 'all';
}

/** Pixel Rewind pictures per game; unknown values become 8. */
export function pixelCount(raw: unknown): number {
  const n = Number(raw);
  return (PICTURE_COUNTS as readonly number[]).includes(n) ? n : 8;
}

/** Pixel Rewind category; unknown values become Mixed. */
export function pixelCat(raw: unknown): PixelCat {
  return (PIXEL_CHOICES as readonly unknown[]).includes(raw) ? (raw as PixelCat) : 'mixed';
}

/** Clock Clash rounds; unknown values become 3. */
export function clockRounds(raw: unknown): number {
  const n = Number(raw);
  return (CLOCK_ROUNDS as readonly number[]).includes(n) ? n : 3;
}

/** Clock Clash seconds per bank; unknown values become 30. */
export function clockBank(raw: unknown): number {
  const n = Number(raw);
  return (CLOCK_OPTIONS as readonly number[]).includes(n) ? n : 30;
}

/** Clock Clash pack; unknown values become Mixed. */
export function clockPack(raw: unknown): PackChoice {
  return (PACK_CHOICES as readonly unknown[]).includes(raw) ? (raw as PackChoice) : 'mixed';
}

/** Riddle difficulty; unknown values become The Climb. */
export function riddleLevel(raw: unknown): RiddleLevel {
  return (LEVELS as readonly unknown[]).includes(raw) ? (raw as RiddleLevel) : 'climb';
}











/** Words in a Balloon Pop game; unknown values become 3. */
export function hangmanRounds(raw: unknown): number {
  const n = Number(raw);
  return (ROUND_OPTIONS as readonly number[]).includes(n) ? n : 3;
}

/** Bingo marking; unknown values become automatic. */
export function bingoDaub(raw: unknown): Daub {
  return DAUBS.includes(raw as Daub) ? (raw as Daub) : 'auto';
}

/** Bingo winning pattern; unknown values become a line. */
export function bingoPattern(raw: unknown): BingoPattern {
  return PATTERNS.includes(raw as BingoPattern) ? (raw as BingoPattern) : 'line';
}

/** Hands to win a Dominoes game; unknown values become 6 (six love). */
export function dominoTarget(raw: unknown): number {
  const n = Number(raw);
  return (TARGETS as readonly number[]).includes(n) ? n : 6;
}

export function isOnlineGame(id: string): id is OnlineGameId {
  return Object.prototype.hasOwnProperty.call(ONLINE_GAMES, id);
}

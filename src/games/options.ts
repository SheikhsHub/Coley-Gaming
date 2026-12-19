/**
 * Setup choices for each game and the helpers that clean them, kept apart from
 * the rules and their puzzle banks so the lobby loads without them. The rules
 * modules re-export these; the room server uses the same helpers.
 */
import { PACK_IDS, type PackId } from './clockclash/packIndex';
import type { OnlineGameId } from '../online/protocol';
import type { SpadesSettings } from './spades/rules';
import type { MysteryOptions } from './mystery/rules';
import type { ImposterOptions } from './imposter/rules';
import { CASE_OPTIONS } from './mystery/cases';
import { PACKS, MIX_ID } from './sketch/words';

export const ART_ID = 'art';
export const PACK_OPTIONS = [
  { id: ART_ID, label: 'Art gallery' },
  ...PACKS.map((p) => ({ id: p.id, label: p.label })),
  { id: MIX_ID, label: 'Mix of everything' },
];

export const LINK_PUZZLE_COUNTS = [4, 6] as const;
export const RIDDLE_COUNTS = [8, 12] as const;
export const RIDDLE_LEVELS = ['climb', '200', '400', '600'] as const;
export type RiddleLevel = (typeof RIDDLE_LEVELS)[number];
export const THINK_COUNTS = [8, 12] as const;
export const TUG_LIMITS = [15, 25] as const;
export const TUG_LEVELS = ['mixed', '1', '2', '3'] as const;
export type TugLevel = (typeof TUG_LEVELS)[number];
export const TUG_KINDS = ['all', 'words', 'pictures'] as const;
export type TugKinds = (typeof TUG_KINDS)[number];
export const CLOCK_ROUNDS = [3, 5] as const;
export const CLOCK_OPTIONS = [30, 60] as const;
export type PackChoice = 'mixed' | 'mixed-words' | 'mixed-pictures' | PackId;
export const PACK_CHOICES: readonly PackChoice[] = ['mixed', 'mixed-words', 'mixed-pictures', ...PACK_IDS];
export const HANGMAN_ROUNDS = [3, 5] as const;
export const LB_ROUNDS = [8, 5, 12] as const;
export const LB_LEVELS = ['medium', 'challenging', 'hard', 'adaptive'] as const;
export const GS_CARDS = [16, 10, 24] as const;
export const GS_MODES = ['matched', '1', '2', '3', 'climb', 'adaptive'] as const;
export const MV_CARDS_OPT = [9, 6, 12] as const;
export const MV_STUDY = [15, 10, 20] as const;
export type BingoPattern = 'line' | 'corners' | 'full';
export const PATTERNS: BingoPattern[] = ['line', 'corners', 'full'];
export type Daub = 'auto' | 'self';
export const DAUBS: Daub[] = ['auto', 'self'];
export const DOMINO_TARGETS = [1, 3, 6] as const;

export const ONLINE_GAME_IDS = [
  'settable', 'stash', 'five-dice',
  'spades', 'ultimate-ttt', 'checkers', 'morris', 'go', 'cornered', 'imposter', 'mystery', 'sketch', 'gofish', 'four',
  'ttt', 'war', 'ludi', 'dominoes', 'hangman', 'bingo', 'riddles', 'thinktwice', 'hiddenlink', 'clockclash', 'tug', 'lowbattery', 'memoryvault', 'grammar', 'crosswords', 'redherring', 'chess',
] as const satisfies readonly OnlineGameId[];

export type ChessMode = 'race' | 'press';
export const RACE_MINUTES = [12, 15, 20] as const;
export const chessMode = (raw: unknown): ChessMode => (raw === 'press' ? 'press' : 'race');
/** Chess Race minutes per player; unknown values become 15. */
export const chessMinutes = (raw: unknown): number => ((RACE_MINUTES as readonly number[]).includes(Number(raw)) ? Number(raw) : 15);

export function isOnlineGame(id: string): id is OnlineGameId {
  return (ONLINE_GAME_IDS as readonly string[]).includes(id);
}

const pick = <T extends number>(list: readonly T[], raw: unknown, fallback: T): T => (list.includes(Number(raw) as T) ? (Number(raw) as T) : fallback);
const pickText = <T,>(list: readonly T[], raw: unknown, fallback: T): T => (list.includes(raw as T) ? (raw as T) : fallback);

/** Puzzles in a Hidden Link game; unknown values become 6. */
export const linkPuzzles = (raw: unknown): number => pick(LINK_PUZZLE_COUNTS, raw, 6);
/** Crosswise puzzle ids, easiest first (kept here so the lobby never loads the grids). */
export const CROSS_PUZZLE_IDS = ['animal-kingdom', 'around-the-house', 'baby-shower', 'computer-terms', 'cookout', 'holidays', 'kitchen', 'old-time-sayings', 'school-days', '90s-nostalgia', 'ai', 'cartoon-characters', 'coffee-and-chat', 'family-photos', 'jamaican-kitchen', 'late-night', 'laugh-lines', 'nappy-roots', 'new-dad', 'new-york', 'online-banking', 'riddles', 'sports-talk', 'cartoon-legends', 'cartoon-villains', 'cooking-pro', 'hip-hop-rnb', 'lovers-lane', 'seasons-sights-sounds', 'social-media', 'work-from-home'] as const;
export const crossPuzzle = (raw: unknown): string => pickText<string>(['random', ...CROSS_PUZZLE_IDS], raw, 'random');
export const CROSS_MODES = ['shared', 'duel15', 'duel20'] as const;
export type CrossMode = (typeof CROSS_MODES)[number];
export const crossMode = (raw: unknown): CrossMode => pickText<CrossMode>(CROSS_MODES, raw, 'shared');
/** Red Herring Table level, set by the host: 1 Apprentice, 2 Tactician, 3 Grandmaster. Unknown values become Apprentice. */
export const RH_LEVEL_IDS = ['apprentice', 'tactician', 'grandmaster'] as const;
export const redHerringLevel = (raw: unknown): 1 | 2 | 3 => (RH_LEVEL_IDS.indexOf(raw as (typeof RH_LEVEL_IDS)[number]) + 1 || 1) as 1 | 2 | 3;
/** Riddles in a Riddle Me This game; unknown values become 8. */
export const riddleCount = (raw: unknown): number => pick(RIDDLE_COUNTS, raw, 8);
/** Riddle difficulty; unknown values become The Climb. */
export const riddleLevel = (raw: unknown): RiddleLevel => pickText(RIDDLE_LEVELS, raw, 'climb');
/** Puzzles in a Think Twice game; unknown values become 8. */
export const thinkCount = (raw: unknown): number => pick(THINK_COUNTS, raw, 8);
/** Tug of War puzzle limit; unknown values become 15. */
export const tugLimit = (raw: unknown): number => pick(TUG_LIMITS, raw, 15);
/** Tug of War level; unknown values become Mixed. */
export const tugLevel = (raw: unknown): TugLevel => pickText(TUG_LEVELS, raw, 'mixed');
/** Tug of War puzzle kinds; unknown values become All. */
export const tugKinds = (raw: unknown): TugKinds => pickText(TUG_KINDS, raw, 'all');
/** Clock Clash rounds; unknown values become 3. */
export const clockRounds = (raw: unknown): number => pick(CLOCK_ROUNDS, raw, 3);
/** Clock Clash seconds per bank; unknown values become 30. */
export const clockBank = (raw: unknown): number => pick(CLOCK_OPTIONS, raw, 30);
/** Clock Clash pack; unknown values become Mixed. */
export const clockPack = (raw: unknown): PackChoice => pickText(PACK_CHOICES, raw, 'mixed');
/** Words in a Balloon Pop game; unknown values become 3. */
export const hangmanRounds = (raw: unknown): number => pick(HANGMAN_ROUNDS, raw, 3);
/** Puzzles in a Low Battery match; unknown values become 8. */
export const lbRounds = (raw: unknown): number => pick(LB_ROUNDS, raw, 8);
/** Low Battery difficulty; unknown values become Medium. */
export const lbLevel = (raw: unknown): (typeof LB_LEVELS)[number] => pickText(LB_LEVELS, raw, 'medium');
/** Questions in a Grammar & Spelling match; unknown values become 16. */
export const gsCards = (raw: unknown): number => pick(GS_CARDS, raw, 16);
/** Grammar & Spelling difficulty; unknown values become matched levels. */
export const gsMode = (raw: unknown): (typeof GS_MODES)[number] => pickText(GS_MODES, raw, 'matched');
/** Cards in a Memory Vault match; unknown values become 9. */
export const mvCards = (raw: unknown): number => pick(MV_CARDS_OPT, raw, 9);
/** Memory Vault study seconds; unknown values become 15. */
export const mvStudy = (raw: unknown): number => pick(MV_STUDY, raw, 15);
/** Bingo marking; unknown values become automatic. */
export const bingoDaub = (raw: unknown): Daub => pickText(DAUBS, raw, 'auto');
/** Bingo winning pattern; unknown values become a line. */
export const bingoPattern = (raw: unknown): BingoPattern => pickText(PATTERNS, raw, 'line');
/** Hands to win a Dominoes game; unknown values become 6 (six love). */
export const dominoTarget = (raw: unknown): number => pick(DOMINO_TARGETS, raw, 6);

export function spadesSettings(raw: Record<string, string> = {}): Partial<SpadesSettings> {
  const removed = ['CH', 'CD', 'HD'].includes(raw.removed ?? '') ? (raw.removed as SpadesSettings['removed']) : 'CH';
  return {
    removed,
    bagPenalty: raw.bagPenalty === '0' ? 0 : 100,
    target: raw.target === '300' ? 300 : 500,
  };
}

/** Murder Mystery options from the host's setup; unknown cases become a random one. */
export function mysteryOptions(variant: string | undefined, names: string[] = []): MysteryOptions {
  return { caseId: CASE_OPTIONS.some((c) => c.id === variant) ? variant : 'random', names: names.map((n) => String(n).slice(0, 40)) };
}

/** Imposter options from the host's setup; unknown values fall back to the defaults. */
export function imposterOptions(variant: string | undefined, settings: Record<string, string> = {}): ImposterOptions {
  return { pack: PACK_OPTIONS.some((p) => p.id === variant) ? variant : ART_ID, rounds: settings.rounds === '3' ? '3' : 'each' };
}

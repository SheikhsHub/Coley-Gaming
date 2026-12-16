/**
 * Clock Clash pack ids and names without the cards, so the lobby and setup
 * can list packs without downloading them. tests/options.test.ts keeps this
 * in step with packs.ts and picturePacks.ts.
 */
export const WORD_IDS = ['phrase', 'acronyms', 'symbols', 'times', 'roman', 'games', 'names', 'riddles', 'teasers'] as const;
export const PICTURE_IDS = ['p-animals', 'p-flags', 'p-landmarks', 'p-food', 'p-style', 'p-stuff', 'p-puzzles'] as const;
export type PackId = (typeof WORD_IDS)[number] | (typeof PICTURE_IDS)[number];
export const PACK_IDS: PackId[] = [...WORD_IDS, ...PICTURE_IDS];
export const PACK_LABELS: Record<PackId, string> = {
  phrase: 'Finish the Phrase',
  acronyms: 'Acronyms',
  symbols: 'Symbols & Units',
  times: 'Times Tables',
  roman: 'Roman Numerals',
  games: 'Playground & Board Games',
  names: 'Famous Names',
  riddles: 'Riddles',
  teasers: 'Brain Teasers',
  'p-animals': 'Animals',
  'p-flags': 'Flags & Symbols',
  'p-landmarks': 'American Landmarks',
  'p-food': 'Food & Sweets',
  'p-style': 'Hair & Style',
  'p-stuff': 'Everyday Things',
  'p-puzzles': 'Picture Puzzles',
};

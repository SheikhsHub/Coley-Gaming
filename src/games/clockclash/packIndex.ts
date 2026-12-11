/**
 * Clock Clash pack ids and names without the cards, so the lobby and setup
 * can list packs without downloading them. tests/options.test.ts keeps this
 * in step with packs.ts and picturePacks.ts.
 */
export const WORD_IDS = ['phrase', 'acronyms', 'symbols', 'times', 'roman', 'games', 'names'] as const;
export const PICTURE_IDS = ['p-animals', 'p-flags', 'p-landmarks', 'p-food', 'p-logos', 'p-toons', 'p-heroes', 'p-faces', 'p-style', 'p-stuff', 'p-puzzles'] as const;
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
  'p-animals': 'Animals',
  'p-flags': 'Flags & Symbols',
  'p-landmarks': 'American Landmarks',
  'p-food': 'Food & Sweets',
  'p-logos': 'Logos',
  'p-toons': 'Cartoons & Video Games',
  'p-heroes': 'Heroes & Villains',
  'p-faces': 'Famous Faces',
  'p-style': 'Hair & Style',
  'p-stuff': 'Everyday Things',
  'p-puzzles': 'Picture Puzzles',
};

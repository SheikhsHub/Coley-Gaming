import { PICTURE_PACKS } from '../clockclash/picturePacks';

const categories = [
  { id: 'animals', title: 'Animals', icon: '🐘', pack: 'p-animals' },
  { id: 'landmarks', title: 'Landmarks', icon: '🏛', pack: 'p-landmarks' },
  { id: 'food', title: 'Food', icon: '🍎', pack: 'p-food' },
  { id: 'everyday', title: 'Everyday things', icon: '🧩', pack: 'p-stuff' },
  { id: 'flags', title: 'Flags', icon: '🚩', pack: 'p-flags' },
] as const;

export const MV_CATS = categories.map(({ id, title, icon, pack }) => ({
  id, title, icon, n: PICTURE_PACKS[pack][2].length,
}));

/** [category, picture ref, name] */
export const MV_CARDS: [string, string, string][] = categories.flatMap(({ id, pack }) =>
  PICTURE_PACKS[pack][2].map(([name], index): [string, string, string] => [id, `${pack}/${index}`, name]),
);

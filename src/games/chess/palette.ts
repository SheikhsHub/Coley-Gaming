/** House chessboards and piece colours. Pure data, shared by the rules and the screen. */
export type BoardLook = { id: string; name: string; light: string; dark: string };
export type PieceLook = { id: string; name: string; fill: string; edge: string };

export const BOARDS: BoardLook[] = [
  { id: 'classic', name: 'Slate Green & Cream', light: '#f5f1e8', dark: '#16303c' },
  { id: 'blush', name: 'Heather Slate & Cream', light: '#f5f1e8', dark: '#6e8fa3' },
  { id: 'midnight', name: 'Eugenia Blush & Slate Green', light: '#f9e0da', dark: '#142b36' },
  { id: 'butter', name: 'Ochre & Slate Green', light: '#e8b84b', dark: '#314c59' },
];

/**
 * Eight piece colours. White, Black and Pink are the house three; the other
 * five come from the Kyoto Salon palette (vermilion, ochre gold, heather slate)
 * plus jade and plum, chosen to read on all four boards.
 */
export const PIECE_COLOURS: PieceLook[] = [
  { id: 'white', name: 'White', fill: '#fbf9f3', edge: '#142b36' },
  { id: 'black', name: 'Black', fill: '#16191c', edge: '#f5f1e8' },
  { id: 'pink', name: 'Pink', fill: '#e8478b', edge: '#fff4f8' },
  { id: 'gold', name: 'Gold', fill: '#e8b84b', edge: '#142b36' },
  { id: 'vermilion', name: 'Vermilion', fill: '#e05a47', edge: '#fff4ef' },
  { id: 'heather', name: 'Heather', fill: '#8fb0c4', edge: '#142b36' },
  { id: 'jade', name: 'Jade', fill: '#2f9e84', edge: '#f5f1e8' },
  { id: 'plum', name: 'Plum', fill: '#6a2f6b', edge: '#f5f1e8' },
];

export const boardOf = (id: string) => BOARDS.find((x) => x.id === id) ?? BOARDS[0]!;
export const pieceOf = (id: string) => PIECE_COLOURS.find((x) => x.id === id) ?? PIECE_COLOURS[0]!;
export const isPieceColour = (id: unknown): id is string => PIECE_COLOURS.some((c) => c.id === id);

/** Relative luminance (0 dark, 1 light) of a piece colour, for the "first mover is lighter" rule. */
export function lightness(id: string): number {
  const hex = pieceOf(id).fill.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

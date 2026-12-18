/** House chessboards and piece colours. Cosmetic only; saved on this device. */
export type BoardLook = { id: string; name: string; light: string; dark: string };
export type PieceLook = { id: string; name: string; fill: string; edge: string };

export const BOARDS: BoardLook[] = [
  { id: 'classic', name: 'Aubergine & Cream', light: '#faf7f2', dark: '#4a1240' },
  { id: 'blush', name: 'Heather Slate & Cream', light: '#faf7f2', dark: '#7289a1' },
  { id: 'midnight', name: 'Blush & Violet-Ink', light: '#f7e1ea', dark: '#181322' },
  { id: 'butter', name: 'Butter & Plum', light: '#f9d873', dark: '#573d52' },
];

export const PIECE_COLOURS: PieceLook[] = [
  { id: 'white', name: 'Cream', fill: '#faf7f2', edge: '#181322' },
  { id: 'black', name: 'Violet-Ink', fill: '#181322', edge: '#faf7f2' },
  { id: 'yellow', name: 'Butter', fill: '#f9d873', edge: '#181322' },
  { id: 'pink', name: 'Rose', fill: '#e8478b', edge: '#faf7f2' },
  { id: 'grey', name: 'Heather Slate', fill: '#7289a1', edge: '#faf7f2' },
  { id: 'purple', name: 'Aubergine', fill: '#4a1240', edge: '#faf7f2' },
  { id: 'teal', name: 'Sage', fill: '#14b8a6', edge: '#181322' },
  { id: 'red', name: 'Crimson', fill: '#c81e32', edge: '#faf7f2' },
];

export type ChessLook = { board: string; w: string; b: string };
const KEY = 'allhere.chessLook';
export const DEFAULT_LOOK: ChessLook = { board: 'classic', w: 'white', b: 'black' };

export function loadLook(): ChessLook {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ChessLook | null;
    if (v && BOARDS.some((x) => x.id === v.board) && v.w !== v.b && [v.w, v.b].every((c) => PIECE_COLOURS.some((p) => p.id === c))) return v;
  } catch { /* storage unavailable */ }
  return DEFAULT_LOOK;
}
export function saveLook(look: ChessLook) {
  try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* storage unavailable */ }
}
export const boardOf = (id: string) => BOARDS.find((x) => x.id === id) ?? BOARDS[0]!;
export const pieceOf = (id: string) => PIECE_COLOURS.find((x) => x.id === id) ?? PIECE_COLOURS[0]!;

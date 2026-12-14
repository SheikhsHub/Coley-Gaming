/** House chessboards and piece colours. Cosmetic only; saved on this device. */
export type BoardLook = { id: string; name: string; light: string; dark: string };
export type PieceLook = { id: string; name: string; fill: string; edge: string };

export const BOARDS: BoardLook[] = [
  { id: 'classic', name: 'Black & white', light: '#f4f1ea', dark: '#3a3940' },
  { id: 'blush', name: 'Pink & grey', light: '#d9d6dc', dark: '#e8478b' },
  { id: 'midnight', name: 'Pink & black', light: '#f6b6cf', dark: '#25242a' },
  { id: 'butter', name: 'Yellow & grey', light: '#f9d873', dark: '#8d8994' },
];

export const PIECE_COLOURS: PieceLook[] = [
  { id: 'white', name: 'White', fill: '#fffaf0', edge: '#25242a' },
  { id: 'black', name: 'Black', fill: '#1b1a1f', edge: '#f4f1ea' },
  { id: 'yellow', name: 'Yellow', fill: '#f9d873', edge: '#25242a' },
  { id: 'pink', name: 'Pink', fill: '#e8478b', edge: '#fffaf0' },
  { id: 'grey', name: 'Grey', fill: '#a19da5', edge: '#25242a' },
  { id: 'purple', name: 'Purple', fill: '#7c3aed', edge: '#fffaf0' },
  { id: 'teal', name: 'Teal', fill: '#14b8a6', edge: '#25242a' },
  { id: 'red', name: 'Red', fill: '#dc2626', edge: '#fffaf0' },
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

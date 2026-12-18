/** House chessboards and piece colours. Cosmetic only; saved on this device. */
export type BoardLook = { id: string; name: string; light: string; dark: string };
export type PieceLook = { id: string; name: string; fill: string; edge: string };

export const BOARDS: BoardLook[] = [
  { id: 'classic', name: 'Slate Green & Cream', light: '#f5f1e8', dark: '#16303c' },
  { id: 'blush', name: 'Heather Slate & Cream', light: '#f5f1e8', dark: '#6e8fa3' },
  { id: 'midnight', name: 'Eugenia Blush & Slate Green', light: '#f9e0da', dark: '#142b36' },
  { id: 'butter', name: 'Ochre & Slate Green', light: '#e8b84b', dark: '#314c59' },
];

export const PIECE_COLOURS: PieceLook[] = [
  { id: 'white', name: 'Cream', fill: '#f5f1e8', edge: '#142b36' },
  { id: 'black', name: 'Slate Green', fill: '#142b36', edge: '#f5f1e8' },
  { id: 'yellow', name: 'Ochre', fill: '#e8b84b', edge: '#142b36' },
  { id: 'pink', name: 'Rose', fill: '#e8478b', edge: '#f5f1e8' },
  { id: 'grey', name: 'Heather Slate', fill: '#6e8fa3', edge: '#f5f1e8' },
  { id: 'purple', name: 'Aubergine', fill: '#4a1240', edge: '#f5f1e8' },
  { id: 'teal', name: 'Sage', fill: '#14b8a6', edge: '#142b36' },
  { id: 'red', name: 'Crimson', fill: '#c81e32', edge: '#f5f1e8' },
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

/** What this device remembers about how you like the board. Cosmetic only. */
import { BOARDS, PIECE_COLOURS } from './palette';
export { BOARDS, PIECE_COLOURS, boardOf, pieceOf } from './palette';

export type ChessLook = { board: string; colour: string | null; legal: boolean };
const KEY = 'allhere.chessLook2';
export const DEFAULT_LOOK: ChessLook = { board: 'classic', colour: null, legal: false };

export function loadLook(): ChessLook {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ChessLook> | null;
    if (v) {
      return {
        board: BOARDS.some((x) => x.id === v.board) ? v.board! : DEFAULT_LOOK.board,
        colour: PIECE_COLOURS.some((x) => x.id === v.colour) ? v.colour! : null,
        legal: v.legal === true,
      };
    }
  } catch { /* storage unavailable */ }
  return DEFAULT_LOOK;
}
export function saveLook(look: ChessLook) {
  try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* storage unavailable */ }
}

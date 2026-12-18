import type { Chess } from 'chess.js';

/**
 * Whether `color` still has enough material to checkmate. Under the usual rule,
 * a player whose flag falls only loses if the opponent could still mate; a lone
 * king, or king with one bishop or one knight, cannot, so the game is a draw.
 */
export function canStillMate(game: Pick<Chess, 'board'>, color: 'w' | 'b'): boolean {
  const pieces = game.board().flat().filter((p) => p && p.color === color && p.type !== 'k');
  if (pieces.length === 0) return false;
  if (pieces.length === 1 && (pieces[0]!.type === 'b' || pieces[0]!.type === 'n')) return false;
  return true;
}

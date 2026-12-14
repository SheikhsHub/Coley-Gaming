import type { Chess, Color, Move } from 'chess.js';
import type { AiLevel, Rng } from '../../engine/types';

const VALUE = { p: 100, n: 320, b: 335, r: 500, q: 900, k: 0 };
const MATE = 100_000;

function ordering(move: Move) {
  return (move.san.endsWith('#') ? MATE : move.san.endsWith('+') ? 65 : 0)
    + (move.captured ? 10 * VALUE[move.captured] - VALUE[move.piece] : 0)
    + (move.promotion ? VALUE[move.promotion] : 0);
}

function evaluate(game: Chess, side: Color) {
  return game.board().flat().reduce((score, piece, index) => {
    if (!piece) return score;
    const file = index % 8;
    const rank = Math.floor(index / 8);
    const center = 7 - Math.abs(file - 3.5) - Math.abs(rank - 3.5);
    const advancement = piece.color === 'w' ? 6 - rank : rank - 1;
    const position = piece.type === 'p' ? advancement * 7 + center * 2
      : piece.type === 'n' || piece.type === 'b' ? center * 7 : 0;
    return score + (piece.color === side ? 1 : -1) * (VALUE[piece.type] + position);
  }, 0);
}

function search(game: Chess, side: Color, remaining: number, alpha: number, beta: number): number {
  if (remaining === 0) return evaluate(game, side);
  const moves = game.moves({ verbose: true }).sort((a, b) => ordering(b) - ordering(a));
  const ours = game.turn() === side;
  if (!moves.length) return game.isCheck() ? (ours ? -1 : 1) * (MATE + remaining) : 0;
  if (game.isInsufficientMaterial() || game.isDrawByFiftyMoves()) return 0;
  let best = ours ? -Infinity : Infinity;
  for (const move of moves.slice(0, 10)) {
    game.move(move);
    const score = move.san.endsWith('#') ? (ours ? 1 : -1) * (MATE + remaining) : search(game, side, remaining - 1, alpha, beta);
    game.undo();
    if (ours) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (alpha >= beta) break;
  }
  return best;
}

/** Searches legal moves and restores the original board, including its move history. */
export function chooseChessMove(game: Chess, level: AiLevel, rng: Rng): Move | undefined {
  const side = game.turn();
  const depth = level === 'expert' ? 3 : level === 'challenging' ? 2 : 1;
  const moves = game.moves({ verbose: true });
  const mate = moves.find((move) => move.san.endsWith('#'));
  if (mate) return mate;
  const scored = moves.map((move) => {
    game.move(move);
    const score = search(game, side, depth - 1, -Infinity, Infinity);
    game.undo();
    return { move, score };
  }).sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best) return undefined;
  const candidates = level === 'simple' && rng() >= 0.3 ? scored.slice(0, 10) : scored.filter((entry) => entry.score === best.score);
  return candidates[Math.floor(rng() * candidates.length)]!.move;
}

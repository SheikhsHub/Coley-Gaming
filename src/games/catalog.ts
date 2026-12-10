/**
 * The lobby's list of games, in build order. `ready` flips to true as each
 * game passes its definition of done (brief §7).
 */

export interface GameInfo {
  id: string;
  name: string;
  tagline: string;
  minPlayers: number;
  maxPlayers: number;
  /** CSS class carrying the game's own colour theme. */
  theme: string;
  featured?: boolean;
  /** Rule variants offered at setup; the first is the default. */
  variants?: { id: string; label: string; hint: string }[];
  /** Seconds per turn when the timer is on. Default 15 (brief §3); Go uses 30 (owner decision 2026-12-10). */
  turnSeconds?: number;
  ready: boolean;
}

export const GAMES: readonly GameInfo[] = [
  { id: 'spades', name: 'Spades', tagline: 'Cookout rules. Partners across.', minPlayers: 4, maxPlayers: 4, theme: 'theme-spades', featured: true, ready: false },
  { id: 'ultimate-ttt', name: 'Ultimate Tic Tac Toe', tagline: 'Nine boards, hidden mines.', minPlayers: 2, maxPlayers: 4, theme: 'theme-uttt', ready: true },
  { id: 'checkers', name: 'Checkers', tagline: 'Classic or Modern with traps.', minPlayers: 2, maxPlayers: 2, theme: 'theme-checkers', ready: true, variants: [
    { id: 'classic', label: 'Classic', hint: 'Standard American rules.' },
    { id: 'modern', label: 'Modern', hint: 'Classic plus four hidden traps, one per quarter of the board.' },
  ] },
  { id: 'morris', name: "Nine Men's Morris", tagline: 'Make a mill, take a piece.', minPlayers: 2, maxPlayers: 2, theme: 'theme-morris', ready: true },
  { id: 'go', name: 'Go', tagline: 'Surround to capture.', minPlayers: 2, maxPlayers: 2, theme: 'theme-go', turnSeconds: 30, ready: true, variants: [
    { id: '9', label: '9×9', hint: 'Quick game, about 15 minutes. Best for learning.' },
    { id: '13', label: '13×13', hint: 'Medium game.' },
    { id: '19', label: '19×19', hint: 'Full-size board. Long game; best on a big screen.' },
  ] },
  { id: 'sketch', name: 'Sketch It', tagline: 'Draw it. Guess it. Fast.', minPlayers: 2, maxPlayers: 4, theme: 'theme-sketch', ready: false },
  { id: 'cornered', name: 'Cornered', tagline: 'Corners only. Never sides.', minPlayers: 2, maxPlayers: 4, theme: 'theme-cornered', ready: false },
];

export function gameById(id: string): GameInfo | undefined {
  return GAMES.find((g) => g.id === id);
}

export const DEFAULT_TURN_SECONDS = 15;

export function turnSeconds(game: GameInfo): number {
  return game.turnSeconds ?? DEFAULT_TURN_SECONDS;
}

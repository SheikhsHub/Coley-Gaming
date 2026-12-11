/**
 * The lobby's list of games, in build order. `ready` flips to true as each
 * game passes its definition of done (brief §7).
 */

const IMPOSTER_PACKS: { id: string; label: string; hint: string }[] = [
  { id: 'art', label: 'Art gallery', hint: 'Easels, murals, the museum gift shop…' },
  { id: 'mix', label: 'Mix of everything', hint: 'Gallery words plus every Sketch It pack.' },
  { id: '90s', label: '90s nostalgia', hint: 'The Sketch It 90s pack.' },
  { id: 'cookout', label: 'Cookout and family', hint: 'The Sketch It cookout pack.' },
  { id: 'modern', label: 'Modern life', hint: 'The Sketch It modern pack.' },
  { id: 'crew', label: 'Our crew', hint: 'The Sketch It crew pack.' },
  { id: 'jamaica', label: 'Jamaican yard', hint: 'The Sketch It Jamaica pack.' },
  { id: 'classics', label: 'Black American classics', hint: 'The Sketch It classics pack.' },
];

import { CASE_OPTIONS } from './mystery/cases';
import { PACKS, PACK_IDS } from './clockclash/packs';
import { PIXEL_CATS } from './pixel/pictures';

export type GameCategory = 'board' | 'cards' | 'dice' | 'domino' | 'expression';
export const CATEGORIES: { id: GameCategory; label: string; blurb: string; mark: string }[] = [
  { id: 'board', label: 'Board', blurb: 'Strategy for two to four.', mark: '♟' },
  { id: 'cards', label: 'Cards', blurb: 'Spades and other table classics.', mark: '♠' },
  { id: 'dice', label: 'Dice', blurb: 'Roll it and race home.', mark: '⚄' },
  { id: 'domino', label: 'Domino', blurb: 'Match the ends.', mark: '⁘' },
  { id: 'expression', label: 'Expression', blurb: 'Trivia, words, drawing and bluffing. Say it, draw it, guess it.', mark: '✦' },
];

export interface GameInfo {
  id: string;
  name: string;
  tagline: string;
  minPlayers: number;
  maxPlayers: number;
  /** Which shelf of the homepage the game sits on. */
  category: GameCategory;
  /** CSS class carrying the game's own colour theme. */
  theme: string;
  featured?: boolean;
  /** Taken off the lobby for now (owner decision 2026-12-11); the game itself is kept. */
  hidden?: boolean;
  /** Rule variants offered at setup; the first is the default. */
  variants?: { id: string; label: string; hint: string; maxPlayers?: number }[];
  /** Seconds per turn when the timer is on. Default 15 (brief §3); Go uses 30 (owner decision 2026-12-10). */
  turnSeconds?: number;
  /** Text for the timer switch at setup; default "N-second turn timer". */
  timerLabel?: string;
  /** The clock is the game: no timer switch at setup. */
  alwaysTimed?: boolean;
  /** No computer players (a computer cannot draw or read drawings). */
  humansOnly?: boolean;
  /** Variant ids that need a typed word list before starting. */
  wordsInputVariant?: string;
  /** House-rule settings shown at setup; the first option of each is the default. */
  settings?: { id: string; label: string; hint?: string; options: { id: string; label: string }[] }[];
  /** Seat captions at setup, e.g. which seats are partners. */
  seatLabels?: string[];
  ready: boolean;
}

/** The variants that fit `players`; the first is the default. */
export function variantsFor(game: GameInfo, players: number): NonNullable<GameInfo['variants']> {
  return (game.variants ?? []).filter((v) => !v.maxPlayers || players <= v.maxPlayers);
}

export const GAMES: readonly GameInfo[] = [
  { id: 'spades', category: 'cards', name: 'Spades', tagline: 'Cookout rules. Partners across.', minPlayers: 4, maxPlayers: 4, theme: 'theme-spades', featured: true, ready: true,
    settings: [
      { id: 'removed', label: '2s taken out for the Jokers', hint: 'Two Jokers join the deck as the strongest spades, so two 2s come out.', options: [{ id: 'CH', label: '2♣ & 2♥' }, { id: 'CD', label: '2♣ & 2♦' }, { id: 'HD', label: '2♥ & 2♦' }] },
      { id: 'bagPenalty', label: 'Bags', hint: 'A bag is a book won beyond your team’s bid.', options: [{ id: '100', label: '10 bags = −100' }, { id: '0', label: 'No bag penalty' }] },
      { id: 'target', label: 'Play to', hint: '300 is a shorter game.', options: [{ id: '500', label: '500' }, { id: '300', label: '300' }] },
    ],
    seatLabels: ['Team 1 · partners with the 3rd seat', 'Team 2 · partners with the 4th seat', 'Team 1 · partners with the 1st seat', 'Team 2 · partners with the 2nd seat'] },
  { id: 'ultimate-ttt', category: 'board', name: 'Ultimate Tic Tac Toe', tagline: 'Nine boards, hidden mines.', minPlayers: 2, maxPlayers: 4, theme: 'theme-uttt', ready: true },
  { id: 'checkers', category: 'board', name: 'Checkers', tagline: 'Classic, or Modern with mines and a shield.', minPlayers: 2, maxPlayers: 2, theme: 'theme-checkers', ready: true, variants: [
    { id: 'classic', label: 'Classic', hint: 'Standard American rules.' },
    { id: 'modern', label: 'Modern', hint: 'Flying kings, 2 secret mines each that you plant in your own half, and one shield per game.' },
  ] },
  { id: 'ttt', category: 'board', name: 'Tic Tac Toe', tagline: 'Classic 3×3, or Modern 6×6 for up to four.', minPlayers: 2, maxPlayers: 4, theme: 'theme-ttt', ready: true, variants: [
    { id: 'classic', label: 'Classic', hint: '3×3, three in a row. Two players.', maxPlayers: 2 },
    { id: 'modern', label: 'Modern', hint: '6×6, four in a row. Two to four players.' },
  ] },
  { id: 'ludi', category: 'dice', name: 'Ludi', tagline: 'Roll a six to come out. Send them home.', minPlayers: 2, maxPlayers: 4, theme: 'theme-ludi', ready: true },
  { id: 'dominoes', category: 'domino', name: 'Dominoes', tagline: 'Match the ends. Domino!', minPlayers: 2, maxPlayers: 4, theme: 'theme-dominoes', turnSeconds: 20, ready: true,
    settings: [
      { id: 'target', label: 'Play to', hint: 'First to win this many hands wins the game.', options: [{ id: '6', label: 'Six love · 6 hands' }, { id: '3', label: '3 hands' }, { id: '1', label: '1 hand' }] },
      { id: 'partners', label: 'Partners', hint: 'Four players only. Partners sit across: Players 1 & 3 against Players 2 & 4, and a hand won by either counts for both.', options: [{ id: 'off', label: 'Every player for themselves' }, { id: 'on', label: 'Partners (4 players)' }] },
    ] },
  { id: 'factfib', category: 'expression', hidden: true, name: 'Fact or Fib', tagline: "'80s, '90s and 2000s claims. Call it on your phone, in secret.", minPlayers: 2, maxPlayers: 4, theme: 'theme-factfib', turnSeconds: 20, ready: true,
    settings: [
      { id: 'cards', label: 'Cards', hint: 'Highest score after the last card wins. Ties go to sudden death.', options: [{ id: '10', label: '10 cards' }, { id: '20', label: '20 cards' }] },
    ] },
  { id: 'timecapsule', category: 'expression', hidden: true, name: 'Time Capsule', tagline: 'Guess the year it happened. Closest wins, exact pays double.', minPlayers: 2, maxPlayers: 4, theme: 'theme-timecapsule', turnSeconds: 25, ready: true,
    settings: [
      { id: 'events', label: 'Events', hint: 'Highest score after the last event wins. The last one is worth double; ties go to sudden death.', options: [{ id: '12', label: '12 events' }, { id: '8', label: '8 events' }] },
      { id: 'era', label: 'Years', hint: 'Classic is the 1980s to early 2010s. Now is 2010 to 2025, for the kids.', options: [{ id: 'all', label: 'All years' }, { id: 'classic', label: 'Classic (1984–2014)' }, { id: 'now', label: 'Now (2010–2025)' }] },
    ] },
  { id: 'timeline', category: 'expression', hidden: true, name: 'Timeline Wars', tagline: 'Put each event in its place. Bank it or push your luck.', minPlayers: 2, maxPlayers: 4, theme: 'theme-timeline', turnSeconds: 30, ready: true,
    settings: [
      { id: 'turns', label: 'Turns each', hint: 'Every player gets the same number of turns. Highest score wins.', options: [{ id: '4', label: '4 turns each' }, { id: '6', label: '6 turns each' }] },
      { id: 'era', label: 'Years', hint: 'Classic is the 1980s to early 2010s. Now is 2010 to 2025, for the kids.', options: [{ id: 'all', label: 'All years' }, { id: 'classic', label: 'Classic (1984–2014)' }, { id: 'now', label: 'Now (2010–2025)' }] },
    ] },
  { id: 'auction', category: 'expression', hidden: true, name: 'Auction House', tagline: 'Bid on the category before you see the question.', minPlayers: 2, maxPlayers: 4, theme: 'theme-auction', turnSeconds: 20, ready: true,
    settings: [
      { id: 'pack', label: 'Questions', hint: 'Brain is quick math and punctuation.', options: [{ id: 'all', label: 'Everything' }, { id: 'nostalgia', label: '’90s & 2000s' }, { id: 'now', label: 'Gen Z & now' }, { id: 'brain', label: 'Brain' }] },
      { id: 'level', label: 'Difficulty', hint: 'Medium opens at 200 (+100 a raise). Challenging opens at 400 (+200). Hard opens at 600 (+300) with the hardest questions.', options: [{ id: 'medium', label: 'Medium' }, { id: 'challenging', label: 'Challenging' }, { id: 'hard', label: 'Hard' }] },
      { id: 'lots', label: 'Lots', hint: 'Every 4th lot is a Mystery Lot; the last is the Grand Lot and pays double.', options: [{ id: '8', label: '8 lots' }, { id: '12', label: '12 lots' }] },
    ] },
  { id: 'feud', category: 'expression', hidden: true, name: 'Era Feud', tagline: 'Millennials, Gen Z, Gen Alpha: name the top answers.', minPlayers: 2, maxPlayers: 4, theme: 'theme-feud', turnSeconds: 25, ready: true,
    settings: [
      { id: 'era', label: 'Generation', hint: 'Rotate gives every round a different generation.', options: [{ id: 'rotate', label: 'Rotate' }, { id: 'mil', label: 'Millennials' }, { id: 'genz', label: 'Gen Z' }, { id: 'alpha', label: 'Gen Alpha' }] },
      { id: 'level', label: 'Difficulty', hint: 'Medium: top 6 answers, 3 strikes. Challenging: top 7, 3 strikes. Hard: all 8, 2 strikes.', options: [{ id: 'medium', label: 'Medium' }, { id: 'challenging', label: 'Challenging' }, { id: 'hard', label: 'Hard' }] },
      { id: 'rounds', label: 'Rounds', hint: 'The second-to-last round pays double, the last pays triple.', options: [{ id: '4', label: '4 rounds' }, { id: '6', label: '6 rounds' }] },
    ] },
  { id: 'bluff', category: 'expression', hidden: true, name: 'Bluff Master', tagline: 'Write a fake answer. Fool your family. Spot the truth.', minPlayers: 2, maxPlayers: 4, theme: 'theme-bluff', turnSeconds: 45, ready: true,
    settings: [
      { id: 'rounds', label: 'Facts', hint: 'Highest score after the last fact wins. The last one is worth double.', options: [{ id: '5', label: '5 facts' }, { id: '8', label: '8 facts' }] },
      { id: 'level', label: 'Difficulty', hint: 'Easier keeps to 200 and 400 facts. Harder keeps to 400 and 600.', options: [{ id: 'all', label: 'Mixed' }, { id: 'easier', label: 'Easier' }, { id: 'harder', label: 'Harder' }] },
    ] },
  { id: 'hiddenlink', category: 'expression', name: 'Hidden Link', tagline: 'Nine tiles, three hidden groups, one red herring.', minPlayers: 2, maxPlayers: 4, theme: 'theme-hiddenlink', turnSeconds: 90, ready: true,
    settings: [
      { id: 'puzzles', label: 'Puzzles', hint: 'They climb from medium to hard. Ties go to sudden death.', options: [{ id: '6', label: '6 puzzles' }, { id: '4', label: '4 puzzles' }] },
    ] },
  { id: 'bidprove', category: 'expression', name: 'Bid & Prove', tagline: 'How many can you name? Bid high, then prove it.', minPlayers: 2, maxPlayers: 4, theme: 'theme-bidprove', turnSeconds: 45, ready: true,
    settings: [
      { id: 'rounds', label: 'Topics', hint: 'Most points after the last topic wins.', options: [{ id: '5', label: '5 topics' }, { id: '8', label: '8 topics' }] },
    ] },
  { id: 'clockclash', category: 'expression', name: 'Clock Clash', tagline: 'A chess clock for trivia. Answer right to pass the clock.', minPlayers: 2, maxPlayers: 4, theme: 'theme-clockclash', turnSeconds: 30, ready: true,
    alwaysTimed: true, timerLabel: 'Each player gets a time bank per round. It only runs on your turn.',
    settings: [
      { id: 'pack', label: 'Cards', hint: 'Mixed plays a different pack each round.', options: [{ id: 'mixed', label: 'Mixed: everything' }, { id: 'mixed-pictures', label: 'Mixed pictures' }, { id: 'mixed-words', label: 'Mixed words' }, ...PACK_IDS.map((id) => ({ id, label: PACKS[id].label }))] },
      { id: 'clock', label: 'Time bank', hint: 'Per player, per round. A wrong answer costs 3 seconds.', options: [{ id: '30', label: '30 seconds' }, { id: '60', label: '60 seconds' }] },
      { id: 'rounds', label: 'Rounds', hint: 'Most rounds won takes the match.', options: [{ id: '3', label: '3 rounds' }, { id: '5', label: '5 rounds' }] },
    ] },
  { id: 'pixel', category: 'expression', name: 'Pixel Rewind', tagline: 'Name the picture as it sharpens. Early guesses score big.', minPlayers: 2, maxPlayers: 4, theme: 'theme-pixel', turnSeconds: 8, ready: true,
    timerLabel: '8 seconds per step, then it sharpens',
    settings: [
      { id: 'cat', label: 'Pictures', hint: 'Mixed takes from every category.', options: [{ id: 'mixed', label: 'Mixed' }, ...PIXEL_CATS.map(([id, title]) => ({ id, label: title }))] },
      { id: 'pictures', label: 'Length', hint: 'Highest score after the last picture wins.', options: [{ id: '8', label: '8 pictures' }, { id: '12', label: '12 pictures' }] },
    ] },
  { id: 'tug', category: 'expression', name: 'Tug of War', tagline: 'Two players, one puzzle. Answer first to pull the rope your way.', minPlayers: 2, maxPlayers: 2, theme: 'theme-tug', turnSeconds: 20, ready: true,
    timerLabel: '20 seconds per puzzle',
    settings: [
      { id: 'kinds', label: 'Puzzles', hint: 'Pictures are photos and picture rebuses. Words are spelling, emoji, scrambles, missing vowels and patterns.', options: [{ id: 'all', label: 'All' }, { id: 'words', label: 'Words' }, { id: 'pictures', label: 'Pictures' }] },
      { id: 'level', label: 'Level', hint: 'Mixed takes from every level.', options: [{ id: 'mixed', label: 'Mixed' }, { id: '1', label: 'Medium' }, { id: '2', label: 'Challenging' }, { id: '3', label: 'Hard' }] },
      { id: 'limit', label: 'Length', hint: 'After the last puzzle, whoever has the knot on their side wins.', options: [{ id: '15', label: '15 puzzles' }, { id: '25', label: '25 puzzles' }] },
    ] },
  { id: 'riddles', category: 'expression', name: 'Riddle Me This', tagline: 'One line at a time. Answer early for double.', minPlayers: 2, maxPlayers: 4, theme: 'theme-riddles', turnSeconds: 15, ready: true,
    settings: [
      { id: 'riddles', label: 'Riddles', hint: 'The last riddle, the Sphinx, is worth double. Ties go to sudden death.', options: [{ id: '8', label: '8 riddles' }, { id: '12', label: '12 riddles' }] },
      { id: 'level', label: 'Difficulty', hint: 'The Climb starts medium and ends hard.', options: [{ id: 'climb', label: 'The Climb' }, { id: '200', label: 'Medium' }, { id: '400', label: 'Challenging' }, { id: '600', label: 'Hard' }] },
    ] },
  { id: 'hangman', category: 'expression', name: 'Balloon Pop', tagline: 'Call letters. Solve the word before the last balloon pops.', minPlayers: 2, maxPlayers: 4, theme: 'theme-hangman', turnSeconds: 30, ready: true,
    settings: [
      { id: 'rounds', label: 'Words', hint: 'Most points after this many words wins.', options: [{ id: '3', label: '3 words' }, { id: '5', label: '5 words' }] },
    ] },
  { id: 'bingo', category: 'cards', name: 'Bingo', tagline: 'Take turns calling. First to the pattern wins.', minPlayers: 2, maxPlayers: 4, theme: 'theme-bingo', turnSeconds: 10, ready: true,
    settings: [
      { id: 'pattern', label: 'Win with', hint: 'Any row, column or diagonal; the four corners; or every square.', options: [{ id: 'line', label: 'A line' }, { id: 'corners', label: 'Four corners' }, { id: 'full', label: 'Full card' }] },
      { id: 'daub', label: 'Marking', hint: 'Automatic daubs every card and spots the winner. Mark it yourself: tap your own numbers and race to call Bingo! A false call sits you out until the next ball.', options: [{ id: 'auto', label: 'Automatic' }, { id: 'self', label: 'Mark it yourself' }] },
    ] },
  { id: 'war', category: 'cards', name: 'War', tagline: 'Flip. Highest card takes them all.', minPlayers: 2, maxPlayers: 4, theme: 'theme-war', turnSeconds: 10, ready: true,
    settings: [
      { id: 'length', label: 'I declare war', hint: 'Timed: when time is up, most cards wins. Unlimited: play until one player has every card — can run long into the night.', options: [{ id: '15', label: 'Timed · 15 min' }, { id: '30', label: 'Timed · 30 min' }, { id: '60', label: 'Timed · 1 hour' }, { id: 'full', label: 'Unlimited' }] },
    ] },
  { id: 'gofish', category: 'cards', name: 'Go Fish', tagline: 'Got any sevens? Collect the most books.', minPlayers: 2, maxPlayers: 4, theme: 'theme-gofish', turnSeconds: 20, ready: true },
  { id: 'four', category: 'board', name: 'Four in a Row', tagline: 'Drop discs. Line up four.', minPlayers: 2, maxPlayers: 2, theme: 'theme-four', ready: true },
  { id: 'morris', category: 'board', name: "Nine Men's Morris", tagline: 'Make a mill, take a piece.', minPlayers: 2, maxPlayers: 2, theme: 'theme-morris', ready: true },
  { id: 'go', category: 'board', name: 'Go', tagline: 'Surround to capture.', minPlayers: 2, maxPlayers: 2, theme: 'theme-go', turnSeconds: 30, ready: true, variants: [
    { id: '9', label: '9×9', hint: 'Quick game, about 15 minutes. Best for learning.' },
    { id: '13', label: '13×13', hint: 'Medium game.' },
    { id: '19', label: '19×19', hint: 'Full-size board. Long game; best on a big screen.' },
  ] },
  { id: 'sketch', category: 'expression', name: 'Sketch It', tagline: 'Draw it. Guess it. Fast.', minPlayers: 2, maxPlayers: 4, theme: 'theme-sketch', ready: true,
    humansOnly: true, timerLabel: '60-second drawing timer', wordsInputVariant: 'custom', variants: [
    { id: 'mix', label: 'Mix of all', hint: 'Words from every pack.' },
    { id: '90s', label: '90s nostalgia', hint: 'Game Boy, Tamagotchi, pager, Walkman…' },
    { id: 'cookout', label: 'Cookout and family', hint: 'Grandma, the uncle on the grill, folding chairs…' },
    { id: 'modern', label: 'Modern life', hint: 'Ozempic, Ring doorbell, air fryer, group chat…' },
    { id: 'crew', label: 'Our crew', hint: 'Blow dryer, salon chair, lace front, slam dunk…' },
    { id: 'jamaica', label: 'Jamaican yard', hint: 'Jerk chicken on a drum grill, ackee and saltfish, dutch pot…' },
    { id: 'classics', label: 'Black American classics', hint: 'Soul Train line, durag, Sunday dinner, step show…' },
    { id: 'custom', label: 'Custom', hint: 'Type your own words below.' },
  ] },
  { id: 'imposter', category: 'expression', name: 'Imposter', tagline: 'One of you is faking it. Find them.', minPlayers: 3, maxPlayers: 8, theme: 'theme-imposter', ready: true,
    humansOnly: true, turnSeconds: 40, timerLabel: '40-second turn timer', variants: IMPOSTER_PACKS,
    settings: [
      { id: 'rounds', label: 'Rounds', hint: 'Everyone gets a turn as the imposter, or play a quick three.', options: [{ id: 'each', label: 'One each' }, { id: '3', label: 'Quick 3' }] },
    ] },
  { id: 'mystery', category: 'expression', name: 'Murder Mystery', tagline: 'Someone here did it. Find out who.', minPlayers: 4, maxPlayers: 8, theme: 'theme-mystery', ready: true,
    humansOnly: true, turnSeconds: 60, timerLabel: '60-second turn timer', variants: CASE_OPTIONS },
  { id: 'cornered', category: 'board', name: 'Cornered', tagline: 'Corners only. Never sides.', minPlayers: 2, maxPlayers: 4, theme: 'theme-cornered', ready: true },
];

/** The games the lobby offers: everything not taken off for now. */
export const LOBBY_GAMES: readonly GameInfo[] = GAMES.filter((g) => !g.hidden);

export function gameById(id: string): GameInfo | undefined {
  return GAMES.find((g) => g.id === id);
}

export const DEFAULT_TURN_SECONDS = 15;

export function turnSeconds(game: GameInfo): number {
  return game.turnSeconds ?? DEFAULT_TURN_SECONDS;
}

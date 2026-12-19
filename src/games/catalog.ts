/**
 * The lobby's list of games, in build order. `ready` flips to true as each
 * game passes its definition of done (brief §7).
 */

const IMPOSTER_PACKS: { id: string; label: string; hint: string }[] = [
  { id: 'art', label: 'Art gallery', hint: 'Easels, murals, the museum gift shop…' },
  { id: 'mix', label: 'Mix of everything', hint: 'Gallery words plus all themed packs.' },
  { id: '90s', label: '90s nostalgia', hint: 'The Sketch It 90s pack.' },
  { id: 'cookout', label: 'Cookout and family', hint: 'The Sketch It cookout pack.' },
  { id: 'modern', label: 'Modern life', hint: 'The Sketch It modern pack.' },
  { id: 'crew', label: 'Our crew', hint: 'Salon, campus and sports.' },
  { id: 'classics', label: 'Black American classics', hint: 'Family, music and community.' },
];

import { CASE_OPTIONS } from './mystery/cases';
import { PACK_IDS, PACK_LABELS } from './clockclash/packIndex';
import { SHARED_MOMENTS_ID, SHARED_MOMENTS_LABEL } from './sketch/words';

export type GameCategory = 'board' | 'cards' | 'dice' | 'trivia' | 'brain' | 'expression';
export type GameShelf = GameCategory;
export const CATEGORIES: { id: GameShelf; label: string; blurb: string; mark: string }[] = [
  { id: 'board', label: 'Board Games', blurb: 'Chess, checkers and strategy for two to four.', mark: '♟' },
  { id: 'cards', label: 'Card Games', blurb: 'Deal a hand and play it together.', mark: '♠' },
  { id: 'dice', label: 'Dice & Dominoes', blurb: 'Roll the dice, match the ends.', mark: '⚄' },
  { id: 'trivia', label: 'Trivia & Words', blurb: 'Answer fast, spell right, beat the clock.', mark: '?' },
  { id: 'brain', label: 'Puzzles', blurb: 'Patterns, groups and memory.', mark: '❖' },
  { id: 'expression', label: 'Party Games', blurb: 'Draw, bluff, call the numbers or crack the case together.', mark: '✦' },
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
  /** Shown above the category folders: one lead card and one smaller second card. The game stays in its folder too. */
  featured?: 'lead' | 'second';
  /** Rule variants offered at setup; the first is the default. */
  variants?: { id: string; label: string; hint: string; maxPlayers?: number }[];
  /** Heading shown above variants (e.g. "Categories", "Case", "Rules"). */
  variantLabel?: string;
  /** Seconds per turn when the timer is on. Default 15 (brief §3); Go uses 30 (owner decision 2026-12-10). */
  turnSeconds?: number;
  /** Text for the timer switch at setup; default "N-second turn timer". */
  timerLabel?: string;
  /** Players finish each turn at their own pace. */
  selfPaced?: boolean;
  /** The clock is the game: no timer switch at setup. */
  alwaysTimed?: boolean;
  /** No computer players (a computer cannot draw or read drawings). */
  humansOnly?: boolean;
  /** Random outcomes and forced turns have a computer seat without skill levels. */
  chanceOnly?: boolean;
  /** The selected game difficulty also sets the computer opponent’s ability. */
  sharedDifficulty?: boolean;
  /** Secret hands: two or more people must each play on their own phone (owner decision 2026-12-11). */
  privateHands?: boolean;
  /** Head to head only: two people must each play on their own phone; one device plays the computer. */
  liveOnly?: boolean;
  /** Variant ids that need a typed word list before starting. */
  wordsInputVariant?: string;
  /** Kept playable for existing rooms, but not offered in the lobby or for new rooms. */
  retired?: boolean;
  /** Games offered as modes of one lobby game: the first is the host itself. */
  modes?: readonly { id: string; label: string }[];
  /** A retired game still played as a mode of this lobby game. */
  modeOf?: string;
  /** House-rule settings shown at setup; the first option of each is the default. */
  settings?: { id: string; label: string; hint?: string; options: { id: string; label: string; group?: string }[] }[];
  /** Seat captions at setup, e.g. which seats are partners. */
  seatLabels?: string[];
  ready: boolean;
}

/** The variants that fit `players`; the first is the default. */
export function variantsFor(game: GameInfo, players: number): NonNullable<GameInfo['variants']> {
  return (game.variants ?? []).filter((v) => !v.maxPlayers || players <= v.maxPlayers);
}

export const ALL_GAMES: readonly GameInfo[] = [
  { id: 'spades', category: 'cards', name: 'Spades', tagline: 'Cookout rules. Partners across.', minPlayers: 4, maxPlayers: 4, theme: 'theme-spades', ready: true, privateHands: true,
    settings: [
      { id: 'removed', label: '2s taken out for the Jokers', hint: 'Two Jokers join the deck as the strongest spades, so two 2s come out.', options: [{ id: 'CH', label: '2♣ & 2♥' }, { id: 'CD', label: '2♣ & 2♦' }, { id: 'HD', label: '2♥ & 2♦' }] },
      { id: 'bagPenalty', label: 'Bags', hint: 'A bag is a book won beyond your team’s bid.', options: [{ id: '100', label: '10 bags = −100' }, { id: '0', label: 'No bag penalty' }] },
      { id: 'target', label: 'Play to', hint: '300 is a shorter game.', options: [{ id: '500', label: '500' }, { id: '300', label: '300' }] },
    ],
    seatLabels: ['Team 1 · partners with the 3rd seat', 'Team 2 · partners with the 4th seat', 'Team 1 · partners with the 1st seat', 'Team 2 · partners with the 2nd seat'] },
  { id: 'holdem', category: 'cards', name: 'Hold’em', tagline: 'Build your best five-card hand. Play chips on one device.', minPlayers: 2, maxPlayers: 4, theme: 'theme-spades', ready: true, retired: true },
  { id: 'hold-release', category: 'cards', name: 'Hold or Play', tagline: 'Play one secret card. Bank the pile or play it on the next reveal.', minPlayers: 3, maxPlayers: 4, theme: 'theme-war', ready: true },
  { id: 'chess', category: 'board', name: 'Chess', tagline: 'Head to head on a live clock. Move, then tap your clock.', minPlayers: 2, maxPlayers: 2, theme: 'theme-checkers', ready: true,
    liveOnly: true, alwaysTimed: true, timerLabel: 'Every move is on the clock. After you move, tap your clock to pass the turn.', variantLabel: 'Mode', variants: [
    { id: 'race', label: 'Chess Race', hint: 'Both players get the same time. Move, tap your clock, outlast the other side.' },
    { id: 'press', label: 'Chess Press', hint: 'Start with 5 minutes. Each move adds 15 seconds, a capture adds 30, a promotion adds 45.' },
  ],
    settings: [
      { id: 'minutes', label: 'Chess Race clock', hint: 'Time per player in Chess Race. Chess Press always starts at 5 minutes.', options: [{ id: '15', label: '15 minutes' }, { id: '12', label: '12 minutes' }, { id: '20', label: '20 minutes' }] },
    ] },
  { id: 'ultimate-ttt', category: 'board', name: 'Ultimate Tic Tac Toe', tagline: 'Nine boards, hidden mines.', minPlayers: 2, maxPlayers: 4, theme: 'theme-uttt', ready: true },
  { id: 'checkers', category: 'board', name: 'Flying Kings', tagline: 'Fly your kings across any diagonal, map multi-jumps, and huff missed captures.', minPlayers: 2, maxPlayers: 2, theme: 'theme-checkers', ready: true },
  { id: 'ttt', category: 'board', name: 'Tic Tac Toe', tagline: 'Classic 3×3, or Modern 6×6 for up to four.', minPlayers: 2, maxPlayers: 4, theme: 'theme-ttt', ready: true, retired: true, variants: [
    { id: 'classic', label: 'Classic', hint: '3×3, three in a row. Two players.', maxPlayers: 2 },
    { id: 'modern', label: 'Modern', hint: '6×6, four in a row. Two to four players.' },
  ] },
  { id: 'ludi', category: 'board', name: 'Ludi', tagline: 'Roll a six to come out. Send them home.', minPlayers: 2, maxPlayers: 4, theme: 'theme-ludi', ready: true },
  { id: 'stash', chanceOnly: true, selfPaced: true, timerLabel: 'Take your time handing out each dollar.', category: 'dice', name: 'Left, Right, Stash It', tagline: 'Pass play cash left or right and be the last one to take the pot.', minPlayers: 3, maxPlayers: 8, theme: 'theme-dominoes', ready: true },
  { id: 'five-dice', category: 'dice', name: 'Five Dice', tagline: 'Hold, reroll, and fill eight slots on your scorecard.', minPlayers: 1, maxPlayers: 4, theme: 'theme-dominoes', turnSeconds: 30, ready: true },
  { id: 'solitaire', category: 'cards', name: 'Solitaire', tagline: 'Deal a quiet solo game and build each suit from ace to king.', minPlayers: 1, maxPlayers: 1, theme: 'theme-gofish', ready: true, retired: true },
  { id: 'dominoes', category: 'dice', name: 'Dominoes', tagline: 'Match the ends. Domino!', minPlayers: 2, maxPlayers: 4, theme: 'theme-dominoes', turnSeconds: 20, ready: true,
    settings: [
      // New games are six love or partners, both to six hands. Older rooms saved with 3 or 1 hands still load and play.
      { id: 'partners', label: 'Mode', hint: 'Six love: everyone for themselves, first to win six hands. Partners: four players, partners sit across (Players 1 & 3 against 2 & 4), first team to six hands.', options: [{ id: 'off', label: 'Six love' }, { id: 'on', label: 'Partners (4 players)' }] },
    ] },
  { id: 'settable', category: 'brain', name: 'Set the Table', tagline: 'Slide a row. Make a match. Serve every seat.', minPlayers: 2, maxPlayers: 4, humansOnly: true, alwaysTimed: true, theme: 'theme-settable', ready: true },
  { id: 'hiddenlink', category: 'brain', name: 'Hidden Link', tagline: 'Twelve tiles, four hidden groups of three.', minPlayers: 2, maxPlayers: 4, theme: 'theme-hiddenlink', turnSeconds: 90, ready: true,
    settings: [
      { id: 'puzzles', label: 'Puzzles', hint: 'They climb from medium to hard. Ties go to sudden death.', options: [{ id: '6', label: '6 puzzles' }, { id: '4', label: '4 puzzles' }] },
    ] },
  { id: 'crosswords', category: 'brain', name: 'Crosswise', tagline: 'Themed crosswords. Share one grid, or go Head-to-Head on the clock.', minPlayers: 1, maxPlayers: 4, theme: 'theme-crosswords', turnSeconds: 120, ready: true,
    settings: [
      { id: 'mode', label: 'Mode', hint: 'Shared board: race to claim words on one grid. Head-to-Head: everyone gets the same puzzle privately for 15 or 20 minutes — solve as many words as you can.', options: [
        { id: 'shared', label: 'Shared board' },
        { id: 'duel15', label: 'Head-to-Head · 15 min' },
        { id: 'duel20', label: 'Head-to-Head · 20 min' },
      ] },
      { id: 'puzzle', label: 'Crossword', hint: 'Grouped from Rookie to Grandmaster. Each right word scores 10 a letter. A wrong check costs half.', options: [
        { id: 'random', label: 'Surprise me' },
        { id: 'animal-kingdom', label: 'Animal Kingdom', group: 'Rookie' },
        { id: 'around-the-house', label: 'Around the House', group: 'Rookie' },
        { id: 'baby-shower', label: 'Baby Shower', group: 'Rookie' },
        { id: 'computer-terms', label: 'Computer Terms', group: 'Rookie' },
        { id: 'cookout', label: 'Family Cookout', group: 'Rookie' },
        { id: 'holidays', label: 'Holiday Season', group: 'Rookie' },
        { id: 'kitchen', label: 'In the Kitchen', group: 'Rookie' },
        { id: 'old-time-sayings', label: 'Old-Time Sayings', group: 'Rookie' },
        { id: 'school-days', label: 'School Days', group: 'Rookie' },
        { id: '90s-nostalgia', label: '90s Nostalgia', group: 'Experienced' },
        { id: 'ai', label: 'Artificial Intelligence', group: 'Experienced' },
        { id: 'cartoon-characters', label: 'Cartoon Characters', group: 'Experienced' },
        { id: 'coffee-and-chat', label: 'Coffee & Chat', group: 'Experienced' },
        { id: 'family-photos', label: 'Family Photos', group: 'Experienced' },
        { id: 'jamaican-kitchen', label: 'Jamaican Kitchen', group: 'Experienced' },
        { id: 'late-night', label: 'Late Night & Sleep', group: 'Experienced' },
        { id: 'laugh-lines', label: 'Laugh Lines & Leading Men', group: 'Experienced' },
        { id: 'nappy-roots', label: 'Nappy Roots', group: 'Experienced' },
        { id: 'new-dad', label: 'New Dad', group: 'Experienced' },
        { id: 'new-york', label: 'New York', group: 'Experienced' },
        { id: 'online-banking', label: 'Online Banking', group: 'Experienced' },
        { id: 'riddles', label: 'Riddle Me This', group: 'Experienced' },
        { id: 'sports-talk', label: 'Sports Talk', group: 'Experienced' },
        { id: 'cartoon-legends', label: 'Cartoon Legends', group: 'Grandmaster' },
        { id: 'cartoon-villains', label: 'Cartoon Villains', group: 'Grandmaster' },
        { id: 'cooking-pro', label: 'Cooking Like a Pro', group: 'Grandmaster' },
        { id: 'hip-hop-rnb', label: 'Hip Hop & R&B', group: 'Grandmaster' },
        { id: 'lovers-lane', label: 'Lovers Lane', group: 'Grandmaster' },
        { id: 'seasons-sights-sounds', label: 'Seasons, Sights & Sounds', group: 'Grandmaster' },
        { id: 'social-media', label: 'Social Media', group: 'Grandmaster' },
        { id: 'work-from-home', label: 'Work From Home', group: 'Grandmaster' },
      ] },
    ] },
  { id: 'redherring', category: 'brain', name: 'Double Take', tagline: 'Sixteen words, four Links, one decoy. Solo, or race the table.', minPlayers: 1, maxPlayers: 4, theme: 'theme-redherring', turnSeconds: 90, ready: true, featured: 'second', selfPaced: true, privateHands: true,
    settings: [
      { id: 'level', label: 'Table level', hint: 'Everyone at the table plays the same board. First to solve all four Links wins; then most Links, then most Assumptions left.', options: [
        { id: 'apprentice', label: 'Rookie' },
        { id: 'tactician', label: 'Experienced' },
        { id: 'grandmaster', label: 'Grandmaster' },
      ] },
    ] },
  { id: 'clockclash', category: 'trivia', name: 'Clock Clash', tagline: 'A chess clock for trivia. Answer right to pass the clock.', minPlayers: 2, maxPlayers: 4, theme: 'theme-clockclash', turnSeconds: 30, ready: true,
    alwaysTimed: true, timerLabel: 'Each player gets a time bank per round. It only runs on your turn.',
    settings: [
      { id: 'pack', label: 'Cards', hint: 'Mixed plays a different pack each round.', options: [{ id: 'mixed', label: 'Mixed: everything' }, { id: 'mixed-pictures', label: 'Mixed pictures' }, { id: 'mixed-words', label: 'Mixed words' }, ...PACK_IDS.map((id) => ({ id, label: PACK_LABELS[id] }))] },
      { id: 'clock', label: 'Time bank', hint: 'Per player, per round. A wrong answer costs 3 seconds.', options: [{ id: '30', label: '30 seconds' }, { id: '60', label: '60 seconds' }] },
      { id: 'rounds', label: 'Rounds', hint: 'Most rounds won takes the match.', options: [{ id: '3', label: '3 rounds' }, { id: '5', label: '5 rounds' }] },
    ] },
  { id: 'tug', category: 'trivia', name: 'Tug of War', tagline: 'Two players, one puzzle. Answer first to pull the rope your way.', minPlayers: 2, maxPlayers: 2, theme: 'theme-tug', turnSeconds: 20, ready: true, retired: true, modeOf: 'thinktwice',
    timerLabel: '20 seconds per puzzle',
    settings: [
      { id: 'kinds', label: 'Puzzles', hint: 'Pictures are photos and picture rebuses. Words are spelling, emoji, scrambles, missing vowels and patterns.', options: [{ id: 'all', label: 'All' }, { id: 'words', label: 'Words' }, { id: 'pictures', label: 'Pictures' }] },
      { id: 'level', label: 'Level', hint: 'Mixed takes from every level.', options: [{ id: 'mixed', label: 'Mixed' }, { id: '1', label: 'Rookie' }, { id: '2', label: 'Experienced' }, { id: '3', label: 'Grandmaster' }] },
      { id: 'limit', label: 'Length', hint: 'After the last puzzle, whoever has the knot on their side wins.', options: [{ id: '15', label: '15 puzzles' }, { id: '25', label: '25 puzzles' }] },
    ] },
  { id: 'riddles', category: 'trivia', name: 'Riddles', tagline: 'One line at a time. Answer early for double.', minPlayers: 2, maxPlayers: 4, theme: 'theme-riddles', turnSeconds: 15, ready: true, retired: true, modeOf: 'thinktwice',
    settings: [
      { id: 'riddles', label: 'Riddles', hint: 'The last riddle, the Sphinx, is worth double. Ties go to sudden death.', options: [{ id: '8', label: '8 riddles' }, { id: '12', label: '12 riddles' }] },
      { id: 'level', label: 'Difficulty', hint: 'The Climb starts at Rookie and ends at Grandmaster.', options: [{ id: 'climb', label: 'The Climb' }, { id: '200', label: 'Rookie' }, { id: '400', label: 'Experienced' }, { id: '600', label: 'Grandmaster' }] },
    ] },
  { id: 'thinktwice', category: 'trivia', name: 'Think Twice', tagline: 'Trick questions, riddles or a head-to-head tug. Think before you answer.', minPlayers: 2, maxPlayers: 4, theme: 'theme-thinktwice', turnSeconds: 25, ready: true,
    modes: [{ id: 'thinktwice', label: 'Trick questions' }, { id: 'riddles', label: 'Riddles' }, { id: 'tug', label: 'Tug of War · 2 players' }],
    settings: [
      { id: 'puzzles', label: 'Puzzles', hint: 'Puzzles get harder as you go. The last one is worth double; ties go to sudden death.', options: [{ id: '8', label: '8 puzzles' }, { id: '12', label: '12 puzzles' }] },
    ] },
  { id: 'lowbattery', category: 'trivia', name: 'Low Battery', tagline: 'Light up the phrase before the phone dies.', minPlayers: 2, maxPlayers: 6, theme: 'theme-lowbattery', turnSeconds: 15, ready: true,
    sharedDifficulty: true, timerLabel: '15 seconds per letter call',
    settings: [
      { id: 'level', label: 'Difficulty', hint: 'Rookie starts with 7 bars. Grandmaster gives you 5. Adaptive raises the difficulty after three hits and eases up after three misses.', options: [{ id: 'medium', label: 'Rookie' }, { id: 'hard', label: 'Grandmaster' }, { id: 'adaptive', label: 'Adaptive' }] },
      { id: 'rounds', label: 'Puzzles', hint: 'Most points after the last puzzle wins; a tie plays sudden death.', options: [{ id: '8', label: '8 puzzles' }, { id: '5', label: '5 puzzles' }, { id: '12', label: '12 puzzles' }] },
    ] },
  { id: 'grammar', category: 'trivia', name: 'Teacher’s Pet', tagline: 'Spot the spelling and grammar slip on the sign, the cake, the group chat. Fix it first.', minPlayers: 2, maxPlayers: 6, theme: 'theme-grammar', turnSeconds: 25, ready: true,
    sharedDifficulty: true, timerLabel: '25 seconds to buzz · answer time varies by question',
    settings: [
      { id: 'level', label: 'Difficulty', hint: 'The computer hosts and judges every answer. Adaptive adjusts after three correct or three wrong answers.', options: [{ id: '2', label: 'Experienced' }, { id: '3', label: 'Grandmaster' }, { id: 'adaptive', label: 'Adaptive' }] },
      { id: 'cards', label: 'Questions', hint: 'The last question is the Red Pen Finale, worth double. Ties go to sudden death.', options: [{ id: '16', label: '16 questions' }, { id: '10', label: '10 questions' }, { id: '24', label: '24 questions' }] },
    ] },
  { id: 'memoryvault', category: 'brain', name: 'Memory Vault', tagline: 'Study nine pictures. Then something changes.', minPlayers: 2, maxPlayers: 6, theme: 'theme-memoryvault', turnSeconds: 20, ready: true,
    humansOnly: true, timerLabel: '20 seconds to answer (the study clock always runs)',
    settings: [
      { id: 'cards', label: 'Cards', hint: 'The match runs What’s missing? (200), then the glowing square (400), then two pictures swapped (600).', options: [{ id: '9', label: '9 cards' }, { id: '6', label: '6 cards' }, { id: '12', label: '12 cards' }] },
      { id: 'study', label: 'Study time', hint: 'Seconds everyone gets to study the nine pictures.', options: [{ id: '15', label: '15 seconds' }, { id: '10', label: '10 seconds' }, { id: '20', label: '20 seconds' }] },
    ] },
  { id: 'hangman', category: 'expression', name: 'Balloon Pop', tagline: 'Call letters. Solve the word before the last balloon pops.', minPlayers: 2, maxPlayers: 4, theme: 'theme-hangman', turnSeconds: 30, ready: true, retired: true,
    settings: [
      { id: 'rounds', label: 'Words', hint: 'Most points after this many words wins.', options: [{ id: '3', label: '3 words' }, { id: '5', label: '5 words' }] },
    ] },
  { id: 'bingo', chanceOnly: true, category: 'expression', name: 'Bingo', tagline: 'Take turns calling. First to the pattern wins.', minPlayers: 2, maxPlayers: 8, theme: 'theme-bingo', turnSeconds: 10, ready: true,
    settings: [
      { id: 'pattern', label: 'Win with', hint: 'Any row, column or diagonal; the four corners; or every square.', options: [{ id: 'line', label: 'A line' }, { id: 'corners', label: 'Four corners' }, { id: 'full', label: 'Full card' }] },
      { id: 'daub', label: 'Marking', hint: 'Automatic daubs every card and spots the winner. Mark it yourself: tap your own numbers and race to call Bingo! A false call sits you out until the next ball.', options: [{ id: 'auto', label: 'Automatic' }, { id: 'self', label: 'Mark it yourself' }] },
    ] },
  { id: 'war', chanceOnly: true, category: 'cards', name: 'I Declare War', tagline: 'Flip. Highest card takes them all.', minPlayers: 2, maxPlayers: 2, theme: 'theme-war', turnSeconds: 10, ready: true, retired: true,
    settings: [
      { id: 'length', label: 'Game length', hint: 'Timed: when time is up, most cards wins. Unlimited: play until one player has every card — can run long into the night.', options: [{ id: '15', label: 'Timed · 15 min' }, { id: '30', label: 'Timed · 30 min' }, { id: '60', label: 'Timed · 1 hour' }, { id: 'full', label: 'Unlimited' }] },
    ] },
  { id: 'gofish', category: 'cards', name: 'Go Fish', tagline: 'Got any sevens? Collect the most books.', minPlayers: 2, maxPlayers: 4, theme: 'theme-gofish', turnSeconds: 20, ready: true },
  { id: 'four', category: 'board', name: 'Four in a Row', tagline: 'Classic drop or Drop Out with 2 bottom pulls per game.', minPlayers: 2, maxPlayers: 2, theme: 'theme-four', ready: true, variantLabel: 'Mode', variants: [
    { id: 'classic', label: 'Classic', hint: 'Drop discs into the grid. First to line up four wins.' },
    { id: 'dropout', label: 'Drop Out', hint: 'Classic plus 2 drops per game: pull one of your own bottom discs out to shift the whole column.' },
  ] },
  { id: 'morris', category: 'board', name: "Nine Men's Morris", tagline: 'Make a mill, take a piece.', minPlayers: 2, maxPlayers: 2, theme: 'theme-morris', ready: true, retired: true },
  { id: 'go', category: 'board', name: 'Go', tagline: 'Surround to capture.', minPlayers: 2, maxPlayers: 2, theme: 'theme-go', turnSeconds: 30, ready: true, retired: true, variantLabel: 'Board size', variants: [
    { id: '9', label: '9×9', hint: 'Quick game, about 15 minutes. Best for learning.' },
    { id: '13', label: '13×13', hint: 'Medium game.' },
    { id: '19', label: '19×19', hint: 'Full-size board. Long game; best on a big screen.' },
  ] },
  { id: 'sketch', category: 'expression', name: 'Sketch It', tagline: 'Draw it. Guess it. Fast.', minPlayers: 2, maxPlayers: 4, theme: 'theme-sketch', featured: 'lead', ready: true,
    humansOnly: true, timerLabel: '60-second drawing timer', wordsInputVariant: 'custom', variantLabel: 'Categories', variants: [
    { id: 'everyday', label: 'Everyday things', hint: 'Toothbrush, kite, teddy bear, giraffe, pizza… gets harder each round.' },
    { id: 'scenes', label: 'Silly scenes', hint: 'Dog on a skateboard, cat in a box, penguin with a scarf…' },
    { id: 'holidays', label: 'Holidays', hint: 'Christmas tree, snowman, pumpkin, fireworks, turkey…' },
    { id: 'landmarks', label: 'Landmarks', hint: 'Pyramids, Eiffel Tower, Big Ben, White House, Space Needle…' },
    { id: 'logos', label: 'Logos and icons', hint: 'Apple logo, Nike swoosh, Wi-Fi symbol, peace sign…' },
    { id: 'genz', label: 'Gen Z', hint: 'AirPods, Crocs, boba, Roblox, doomscrolling, rizz…' },
    { id: 'mix', label: 'Mix of all', hint: 'Words from every pack.' },
    { id: '90s', label: '90s nostalgia', hint: 'Game Boy, flip phone, boombox, Walkman, lava lamp…' },
    { id: 'cookout', label: 'Cookout and family', hint: 'Hot dog, ribs, watermelon, lemonade, folding chairs…' },
    { id: 'modern', label: 'Modern life', hint: 'AirPods, drone, air fryer, earbuds, smart watch…' },
    { id: SHARED_MOMENTS_ID, label: SHARED_MOMENTS_LABEL, hint: 'Basketball hoop, graduation cap, porch swing, sneakers…' },
    { id: 'custom', label: 'Custom', hint: 'Type your own words below.' },
  ],
    settings: [
      { id: 'rounds', label: 'Match', hint: '12 or 15 rounds, or Point Race (first to 150 points). Words start easy and get harder.', options: [{ id: '12', label: '12 rounds' }, { id: '15', label: '15 rounds' }, { id: 'race150', label: 'Point Race' }] },
    ] },
  { id: 'imposter', category: 'expression', name: 'Imposter', tagline: 'One of you is faking it. Find them.', minPlayers: 3, maxPlayers: 8, theme: 'theme-imposter', ready: true,
    humansOnly: true, turnSeconds: 40, timerLabel: '40-second turn timer', variantLabel: 'Categories', variants: IMPOSTER_PACKS,
    settings: [
      { id: 'rounds', label: 'Rounds', hint: 'Everyone gets a turn as the imposter, or play a quick three.', options: [{ id: 'each', label: 'One each' }, { id: '3', label: 'Quick 3' }] },
    ] },
  { id: 'mystery', category: 'expression', name: 'Murder Mystery', tagline: 'Someone here did it. Find out who.', minPlayers: 4, maxPlayers: 8, theme: 'theme-mystery', ready: true,
    humansOnly: true, turnSeconds: 60, timerLabel: '60-second turn timer', variantLabel: 'Case', variants: CASE_OPTIONS },
  { id: 'cornered', category: 'board', name: 'Cornered', tagline: 'Corners only. Never sides.', minPlayers: 2, maxPlayers: 4, theme: 'theme-cornered', ready: true },
];

/** The games on offer: every game except retired ones. */
export const GAMES: readonly GameInfo[] = ALL_GAMES.filter((g) => !g.retired);

/** Flagship suite roster: daily/brain, party, and classic table engines including Ultimate Tic Tac Toe and Chess. */
export const TOP_10_IDS = [
  'redherring',
  'crosswords',
  'settable',
  'clockclash',
  'sketch',
  'spades',
  'dominoes',
  'ludi',
  'chess',
  'ultimate-ttt',
  'checkers',
  'four',
  'imposter',
  'mystery',
] as const;

const TOP_10_SET = new Set<string>(TOP_10_IDS);

export const FLAGSHIP_GAMES: readonly GameInfo[] = GAMES.filter((g) => TOP_10_SET.has(g.id));
export const VAULT_GAMES: readonly GameInfo[] = GAMES.filter((g) => !TOP_10_SET.has(g.id));

/** Vault mode (?vault=1) unlocks the 15 archived games for owner access without exposing them to default players. */
export function isVaultEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('vault') === '1') {
      localStorage.setItem('allhere.vault', '1');
      return true;
    }
    if (params.get('vault') === '0') {
      localStorage.removeItem('allhere.vault');
      return false;
    }
    return localStorage.getItem('allhere.vault') === '1';
  } catch {
    return false;
  }
}

export interface LobbyShelfDef {
  id: string;
  label: string;
  blurb: string;
  mark: string;
  folderTheme: string;
  categories: readonly GameCategory[];
}

/**
 * Three fuller, balanced folders for the Top 10 flagship lobby (3 / 4 / 3)
 * dressed in the house palette: Pink, Yellow, and Grey.
 */
export const FLAGSHIP_SHELVES: readonly LobbyShelfDef[] = [
  {
    id: 'classics',
    label: 'Table Classics',
    blurb: 'Cards, bones and board for the whole table.',
    mark: '♠',
    folderTheme: 'folder-red',
    categories: ['cards', 'dice', 'board'],
  },
  {
    id: 'daily',
    label: 'Daily & Brain',
    blurb: 'Daily puzzles, crosswords and fast trivia.',
    mark: '❖',
    folderTheme: 'folder-yellow',
    categories: ['brain', 'trivia'],
  },
  {
    id: 'party',
    label: 'Party & Social',
    blurb: 'Draw, bluff and crack the case together.',
    mark: '✦',
    folderTheme: 'folder-grey',
    categories: ['expression'],
  },
];

const VAULT_SHELF_THEMES: Record<GameCategory, string> = {
  board: 'folder-grey',
  cards: 'folder-red',
  dice: 'folder-yellow',
  trivia: 'folder-grey',
  brain: 'folder-yellow',
  expression: 'folder-red',
};

export function activeShelves(includeVault = false): readonly LobbyShelfDef[] {
  if (!includeVault) return FLAGSHIP_SHELVES;
  return CATEGORIES.map((c) => ({
    ...c,
    folderTheme: VAULT_SHELF_THEMES[c.id],
    categories: [c.id],
  }));
}

export function lobbyGames(includeVault = false): readonly GameInfo[] {
  return includeVault ? GAMES : FLAGSHIP_GAMES;
}

export function gamesForShelf(shelf: GameShelf): readonly GameInfo[] {
  return GAMES.filter((game) => game.category === shelf);
}

export function lobbyGamesForShelf(shelfId: string, includeVault = false): readonly GameInfo[] {
  const def = activeShelves(includeVault).find((s) => s.id === shelfId);
  const pool = lobbyGames(includeVault);
  if (def) return pool.filter((game) => def.categories.includes(game.category));
  return pool.filter((game) => game.category === shelfId);
}

export function gameById(id: string): GameInfo | undefined {
  return ALL_GAMES.find((g) => g.id === id);
}

/** The lobby game that owns a game's modes (the game itself when it has none). */
export function modeHost(game: GameInfo): GameInfo {
  return (game.modeOf && gameById(game.modeOf)) || game;
}

export const DEFAULT_TURN_SECONDS = 15;

export function turnSeconds(game: GameInfo): number {
  return game.turnSeconds ?? DEFAULT_TURN_SECONDS;
}

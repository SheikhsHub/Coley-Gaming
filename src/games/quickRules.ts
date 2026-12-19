/**
 * Short rules and tips shown from the "?" button during any game. Each line
 * matches the rules module of that game; change both together.
 */
export interface RuleSection {
  title: string;
  items: string[];
}

export const QUICK_RULES: Record<string, RuleSection[]> = {
  stash: [
    { title: 'Roll and pass', items: ['Start with $20 in play cash. Roll up to three dice, one for each dollar you can cover.', 'After rolling, tap each die to give $1 to the left or right, put $1 in the Stash Pot, or keep $1 on a dot. Tap End turn when you are ready.'] },
    { title: 'Tips for the pot', items: ['At $0, skip your turns until you receive cash. The last player with cash takes the pot and keeps their own balance.'] },
  ],
  'five-dice': [
    { title: 'Build a roll', items: ['Roll up to three times on your turn. Tap dice to hold them between rolls.', 'Choose one open scorecard slot after any roll. You can take a zero if the dice do not fit.'] },
    { title: 'Scoring tips', items: ['Fill all eight slots. The highest total wins. Equal totals share the win.'] },
  ],
  solitaire: [
    { title: 'Build each suit', items: ['Move all 52 cards to their suit foundations from ace to king. Draw one card at a time and recycle the waste when the stock is empty.'] },
    { title: 'Tips for moving cards', items: ['Build columns down in alternating colors. A king can fill an empty column. Tap a card or run, then tap its destination.'] },
  ],
  chess: [
    { title: 'Rules', items: ['Give checkmate to win. Every move is on the clock: move, then tap your clock to pass the turn. Chess Race gives each player 12, 15 or 20 minutes. Chess Press starts at 5 minutes and adds 15 seconds a move, 30 for a capture, 45 for a promotion.', 'The first game goes to whoever started the room, then to the winner. First to move holds the lighter pieces. A lone king that survives 20 moves is a stalemate draw.'] },
    { title: 'Tips', items: ['Play a friend live from your own phone, or the computer on this one. Your clock keeps running until you tap it. Turn on legal-move hints from the board options if you want them.'] },
  ],
  holdem: [
    { title: 'Rules', items: ['Use any five of your two private cards and the five shared cards. The best hand wins, or the last player left wins when others fold.'] },
    { title: 'Tips', items: ['Pass the device before showing each hand. Check for free or call to match a bet. Chips are for play.'] },
  ],
  'hold-release': [
    { title: 'Rules', items: ['Choose one card each, then reveal together. The highest card collects the pile. Most banked cards wins the match.'] },
    { title: 'Tips', items: ['Once per match you can risk your winning pile on the next reveal. A tie returns it and carries the newly played cards forward.'] },
  ],
  spades: [
    {
      title: 'The basics',
      items: [
        'Four players. Your partner sits across from you; you win and lose as a team.',
        'Each round of four cards is a book. Highest card of the suit led wins it — unless someone plays a spade, then the highest spade wins.',
        'You must follow the suit that was led if you can. If you can’t, you may cut with a spade or throw any card.',
        'Spades can’t be led until someone has cut with one (spades are broken), unless you hold only spades.',
      ],
    },
    {
      title: 'Card order (cookout rules)',
      items: [
        'Strongest trumps: Big Joker, Little Joker, 2♠, then A♠, K♠, Q♠ … 3♠.',
        'The Jokers and the 2♠ count as spades.',
        'Two 2s leave the deck to make room for the Jokers (chosen at setup).',
      ],
    },
    {
      title: 'Bidding',
      items: [
        'Bid how many books you expect to win. Your team’s bid is both bids added.',
        'Your team must bid at least 4 between you (the board).',
        'Nil: you promise to win no books. Made +100, broken −100. Your partner’s bid still counts on its own.',
        'Blind Nil: bid nil before looking at your cards. Made +200, broken −200.',
      ],
    },
    {
      title: 'Scoring',
      items: [
        'Make your team’s bid: 10 points per book bid, plus 1 for each extra book (a bag).',
        'Miss it (set): minus 10 per book bid.',
        'Every 10 bags costs 100 points (unless turned off at setup).',
        'First team to the target (500 or 300) wins. A team at −200 or below loses.',
      ],
    },
    {
      title: 'Tips for new players',
      items: [
        'Counting books: count 1 for each top trump (Jokers, 2♠, A♠) and each side Ace; about 1 for a protected K♠; about ¾ for a King with another card of its suit; 1 for each spade beyond four; and 1 for a missing suit when you hold 3+ spades (you can cut it). Round to get your bid.',
        'Bid a little low rather than high: being set costs far more than a few bags.',
        'When your partner is already winning the book, play low and save your strong cards.',
        'Once your team has made its bid, try to lose books to avoid bags.',
        'If your partner bid Nil, win books for them — cover their low cards.',
        'Keep 💡 Tips on during a game to see the rule that applies right now, a book count while bidding, and Suggest a card.',
      ],
    },
  ],
  'ultimate-ttt': [
    {
      title: 'Two players',
      items: [
        'Nine small boards make one big board. Win a small board with three in a row.',
        'The square you pick sends your opponent to the matching small board. If that board is finished, they can play anywhere.',
        'Win three small boards in a row to win. If nobody does, the most boards won wins.',
      ],
    },
    {
      title: 'Three or four players',
      items: ['One 10×10 grid. Four in a row wins.'],
    },
    {
      title: 'Hidden mines',
      items: [
        'Mines are hidden: one per small board (two per quarter on the big grid).',
        'A mine fires once, on the mark placed on it: the mark flips to the next player, the player skips their next turn, or the mark is wiped off.',
        'The lock code shown at the start proves the mines were set before play. The map is revealed at the end.',
      ],
    },
    {
      title: 'Tips',
      items: ['Think about where your square sends your opponent — avoid sending them to a board they can win.'],
    },
  ],
  checkers: [
    {
      title: 'Flying Kings',
      items: [
        'Move diagonally forward one square. Reach the far row to crown a Flying King.',
        'Flying Kings glide any distance along an open diagonal and can jump an opponent on any diagonal as long as an open square sits behind them on that line.',
        'Map multi-jumps by tapping each landing square in order (1, 2, 3…) — once mapped, your piece flies through the full chain automatically.',
        'A jump is optional: if you skip an available capture, your opponent may huff one of the pieces that missed the jump before taking their turn.',
        'Men start a capture forward, then may continue forward or backward on follow-up jumps in the same chain.',
      ],
    },
    {
      title: 'Tips',
      items: [
        'Keep your back row filled as long as you can — it stops the other side from crowning Flying Kings.',
      ],
    },
  ],
  ludi: [
    {
      title: 'Rules',
      items: [
        'Each player has four pieces in their yard. Roll a 6 to bring one out onto your start square.',
        'Move one piece the number you rolled, around the board and up your own coloured lane to home.',
        'Roll a 6 and you roll again. Three 6s in a row lose your turn.',
        'Land on another player’s piece and it goes back to their yard. Start squares and stars are safe.',
        'You need the exact roll to get home. First to get all four pieces home wins.',
      ],
    },
    {
      title: 'Tips',
      items: ['Don’t park a piece just in front of someone else’s. Six squares ahead of them is the danger zone.'],
    },
  ],
  redherring: [
    {
      title: 'Rules',
      items: [
        'Sort all sixteen words into four hidden Links of four. Pick four, then tap Verify.',
        'Solve your first Link to unlock Reveal: 1 reveal in Rookie, 2 in Experienced, and 3 in Grandmaster. Use Reveal on a word to check if it has a second meaning.',
        'One tempting four is a decoy that crosses two Links. Fall for it and you see why it fooled you.',
        'You start with three Assumptions. Each wrong four costs one; the same wrong four twice only costs once.',
      ],
    },
    {
      title: 'Table mode',
      items: [
        'Everyone gets the same board on their own phone. Your picks and Links stay private; the others see only how many Links you have solved and how many Assumptions you have left.',
        'First to solve all four Links wins. If no one does, the most Links wins, then the most Assumptions left.',
        'When the round ends, everyone sees who fell for the decoy. The host picks one level for the room: Rookie, Experienced or Grandmaster. There is no clock.',
      ],
    },
    {
      title: 'Tips',
      items: ['When a word fits two Links, find which Link can’t be finished without it.'],
    },
  ],
  crosswords: [
    {
      title: 'Shared board',
      items: [
        'One crossword, everyone racing to fill it. Tap a square or a clue, type the answer, then Check.',
        'Right: the word locks in under your colour and scores 10 a letter. Wrong: lose half that and sit out until someone solves a word.',
        'Stuck? Pass. When everyone has passed, or the clock runs out, one word is revealed for nobody.',
        'When every word is in, the highest score wins.',
      ],
    },
    {
      title: 'Head-to-Head (15 or 20 min)',
      items: [
        'Everyone gets the exact same crossword privately on their own board with a 15- or 20-minute match clock.',
        'Solve as many words as you can before time runs out. Your answers stay hidden from opponents, while live word counts stay visible.',
        'Most words solved wins (tie-breaker: highest score, then fastest finish).',
      ],
    },
    {
      title: 'Tips',
      items: ['Start with the words that already have letters showing from crossings.'],
    },
  ],
  hiddenlink: [
    {
      title: 'Rules',
      items: [
        'Twelve tiles hide four groups of three. Some tiles look as if they belong somewhere they don’t.',
        'Pick three tiles that belong together: +200, 400 or 600. Wrong: lose half and sit out until a group falls or everyone has tried.',
        'When three groups are found, the last three stand alone. First to pick what links them wins half.',
        'If the clock runs out, groups still standing score nothing. In a room everyone hunts at once; on one screen you take turns. You may pass; when everyone still in passes, the puzzle ends and the groups left score nothing.',
        'Highest score after the last puzzle wins; a tie goes to sudden-death puzzles.',
      ],
    },
    {
      title: 'Tips',
      items: ['A tile that seems to fit two groups is often a trap. Lock in the group you are sure of.'],
    },
  ],
  clockclash: [
    {
      title: 'Rules',
      items: [
        'Everyone starts each round with the same time bank. Your clock only runs on your turn.',
        'A card shows with four choices. Only the player on the clock can answer.',
        'Right: one point, and the clock passes to the next player.',
        'Wrong: three seconds off your bank and a new card. It is still your turn.',
        'When your bank hits zero you are out of the round. The last player left wins the round.',
        'Each round is one pack. Most rounds won takes the match; a tie goes to total right answers.',
      ],
    },
    {
      title: 'Tips',
      items: ['Symbols show a hint (element, unit, physics) because some letters mean more than one thing.', 'A fast right answer saves your time for later turns.'],
    },
  ],
  tug: [
    {
      title: 'Rules',
      items: [
        'Two players see the same puzzle and race to type the answer.',
        'Right: the knot moves one step toward you. Wrong: it moves one step toward the other player, and you are out of that puzzle.',
        'Skip if you are stuck. When both players are out or skipped, or time runs out, the next puzzle comes up.',
        'Pull the knot five steps to your side to win straight away.',
        'After the last puzzle, whoever has the knot on their side wins. Dead level goes to sudden death.',
      ],
    },
    {
      title: 'Tips',
      items: ['Spelling, scrambles and patterns must be exact. Names and sayings forgive a small typo.'],
    },
  ],
  thinktwice: [
    {
      title: 'Rules',
      items: [
        'A picture or trick question appears. Anyone can answer while the clock runs: tap a choice, or type it when there are no choices.',
        'The first right answer scores 100, 200 or 300, depending on how hard the puzzle is.',
        'A wrong answer costs half and sits you out for the rest of that puzzle. Pass if you are stumped.',
        'When everyone has passed or missed, or time runs out, the answer and the reason are shown.',
        'Puzzles get harder as you go. The last one is worth double; a tie goes to sudden-death puzzles.',
      ],
    },
    {
      title: 'Tips',
      items: ['Read the question twice: many are worded to trip you up.', 'Numbers can be typed as digits or words. Small typos are forgiven on longer answers.'],
    },
  ],
  riddles: [
    {
      title: 'Rules',
      items: [
        'A riddle shows one line at a time. Anyone can type an answer whenever they think they have it.',
        'Right on line 1 pays double, line 2 pays one and a half, line 3 pays the riddle’s 200, 400 or 600.',
        'A wrong answer costs half and sits you out for the rest of that riddle.',
        'Tap Next line for another clue. When everyone still in has asked, or time runs out, the next line shows. After line 3, nobody scores.',
        'The last riddle, the Sphinx, is worth double. Highest score wins; a tie goes to sudden-death riddles.',
      ],
    },
    {
      title: 'Tips',
      items: ['Small typos are forgiven. If you are fairly sure on line 1, answer: the double is worth the risk.'],
    },
  ],
  settable: [
    { title: 'How to play', items: [
      'Swipe a row or column one space. A piece that leaves one edge comes back on the other side.',
      'Match three or more in a line. Matching pieces go to the seats that still need them.',
      'Serve both seats to open the next table. Each table is a little harder than the last.',
    ] },
    { title: 'Dine-In Dash', items: [
      'Start with 60 seconds. Serve both seats to open the next table.',
      'Four in a row earns 10 seconds, five earns 15, and six earns 30. Only the longest match per slide adds time.',
      'The Daily Dash gives everyone the same tables each day. Your first race counts; share it to challenge the family.',
      'In a room, everyone starts together and gets the same puzzles. Most tables wins; pieces matched break ties.',
    ] },
    { title: 'Tips and controls', items: [
      'Start with the item a seat still needs. A bigger match can wait if it serves nobody.',
      'Tap any piece and use the buttons to slide its row or column. On a keyboard, use the arrow keys to select a piece and Shift plus an arrow key to slide.',
    ] },
  ],
  grammar: [
    {
      title: 'Rules',
      items: [
        'The computer shows each question and judges the answers. Buzz, then submit your fix. Questions are worth 200, 400 or 600.',
        'Right or wrong? Find the mistake and type the corrected sentence. Tap “It’s right” if the sentence needs no fix.',
        'Fix the paragraph: catch every mistake. A partial answer scores for each mistake found and ends the question. Finish the phrase: pick the word that belongs. Spot the mistake: type the corrected fact or sentence.',
        'Wrong: lose half and you are locked out. The others get a steal for half; a wrong steal loses half.',
        'Pick Experienced, Grandmaster or Adaptive. Adaptive steps up after three right answers and eases after three wrong answers in a row.',
        'Double Down once per match, before a question shows: that question counts double, right or wrong. The last question is the Red Pen Finale, worth double. Ties go to sudden death.',
      ],
    },
    {
      title: 'Tips',
      items: ['On a paragraph, buzz only when you have found them all, or take the partial points.'],
    },
    {
      title: 'In a room',
      items: [
        'On a shared screen, tap the buzzer with your name. In a room, buzz and submit your answer on your own phone.',
        'Capitals, punctuation and a small typo outside the fix are forgiven; the fix itself must be exact. Spellings must be exact.',
      ],
    },
  ],
  memoryvault: [
    {
      title: 'Rules',
      items: [
        'One device is the Game Master. Nine labeled pictures from one category appear. Everyone studies them until the clock runs out. No notes, no phones.',
        'The vault closes and one of three tests appears: What’s missing? (200), What was in the glowing square? (400), or Two pictures swapped, name both (600).',
        'Buzz to answer. Right: full value. Wrong: lose half, and anyone still in may steal for half. A wrong steal loses half too.',
        'Highest score after the last card wins. A tie goes to sudden-death glowing squares: first right answer wins.',
      ],
    },
    {
      title: 'Tips',
      items: ['Say the names to yourself in order, left to right, top to bottom.'],
    },
    {
      title: 'In a room',
      items: ['The computer is the Game Master and everyone plays on their own phone. Buzz, then type the name (both names for a swap). Small typos are fine, and a distinctive first or last name is enough.'],
    },
  ],
  lowbattery: [
    {
      title: 'Rules',
      items: [
        'A phrase hides on the phone screen. Call letters in turns and buzz when you can solve. Playing against the computer also gives you a computer Game Master.',
        'Letter in the phrase: +25, 50 or 75 for each one that lights up, and you go again. Not in it: one battery bar drains and your turn ends.',
        'Vowels are not free: calling one costs 50, 100 or 150, hit or miss. At −100 points or below you can’t buy a vowel: call consonants only.',
        'Buzz to solve at any time, even on a rival’s turn. Right: 200, 400 or 600 plus 100 for every bar still left. Wrong: lose half the level value, a bar drains, and you are locked out until the next letter lights up.',
        'Battery: Rookie starts with 7 bars, Grandmaster with 5. Adaptive uses 7, 6 or 5 based on your calls and solves. At 0% the phone dies and nobody scores. Running out of time on a call drains a bar too.',
        'When everyone plays on one screen, a person can host and add a custom phrase, charge the battery, give a hint, skip or undo. Most points wins; a tie plays sudden death.',
      ],
    },
    {
      title: 'Tips',
      items: ['Every bar left is worth 100 on a solve, so buzz early when you are sure.'],
    },
    {
      title: 'In a room',
      items: ['The computer is the Game Master and everyone plays on their own phone. Tap a letter on your turn; buzz any time and type the whole phrase (30 seconds). Small typos are forgiven on long phrases. The Game Master tools are one-device only.'],
    },
  ],
  hangman: [
    {
      title: 'Rules',
      items: [
        'Everyone shares one hidden word. The category is shown.',
        'On your turn, call a letter. If it is in the word you get a point for each time it appears, and you go again.',
        'A wrong letter pops one of the six balloons and the turn passes. When the last balloon pops, the word is lost.',
        'Whoever fills in the last letter gets 3 bonus points.',
        'Solve it outright for 5 points plus 1 for every letter still hidden. A wrong solve counts as a miss.',
        'Most points after the chosen number of words wins.',
      ],
    },
    {
      title: 'Tips',
      items: ['Start with common letters like E, A and R. Solving early pays more, but a wrong guess pops a balloon.'],
    },
  ],
  bingo: [
    {
      title: 'Rules',
      items: [
        'Everyone gets a 5×5 card: B 1–15, I 16–30, N 31–45 with a free centre, G 46–60, O 61–75.',
        'Players take turns as the caller. Tap Call to draw a ball.',
        'Automatic marking daubs every card for you. Mark it yourself: tap the called numbers on your own card and race to tap Bingo! first. A false Bingo sits you out until the next ball.',
        'First card to complete the pattern (a line, four corners or the full card) wins. Two cards finishing together share the win.',
        'Tap a player to look at their card and see how many squares they still need.',
      ],
    },
    {
      title: 'Tips',
      items: ['It is all luck, so it is great for little ones. Watch the "needs" count to see who is close.'],
    },
  ],
  dominoes: [
    {
      title: 'Rules',
      items: [
        'Double-six set, 7 tiles each. Play a tile that matches one of the open ends.',
        'Four players: every tile is dealt. If you can’t play, you pass.',
        'Two or three players: if you can’t play, you draw from the boneyard until you can.',
        'The first hand opens with the double six (or the highest double). After that, the last hand’s winner leads.',
        'First to play every tile wins the hand — domino! If nobody can play, the lowest pip count wins.',
        'First to win the chosen number of hands wins the game. Six love is six hands.',
        'Partners are optional with four players: Players 1 & 3 against 2 & 4. A hand won by either partner counts for both. On a block, the lowest single hand wins it for that side.',
        'Slam it: everyone gets two slams a game. Tap Slam, then your tile, and the table shakes on every screen (phones that support it vibrate too).',
      ],
    },
    {
      title: 'Tips',
      items: ['Get rid of heavy tiles and doubles early, and keep the numbers you hold most of open.'],
    },
  ],
  war: [
    {
      title: 'Rules',
      items: [
        'The deck is dealt out evenly, face down. Aces are high.',
        'Everyone flips their top card. The highest card takes all the flipped cards.',
        'A tie for highest is war: the tied players lay three cards face down and flip one more. Highest takes the whole pile. Tie again? War again.',
        'Run out of cards and you are out.',
        'Timed game (15, 30 or 60 minutes): when time is up, the battle in progress finishes, then most cards wins. Unlimited: play until one player has every card.',
        'With the timer on, running out of time flips your card for you.',
      ],
    },
    {
      title: 'Tips',
      items: ['There are no choices in War, so it is all luck. It is a great first card game for little ones learning which card is higher.'],
    },
  ],
  ttt: [
    {
      title: 'Rules',
      items: [
        'Classic: a 3×3 board for two players. Three in a row wins.',
        'Modern: a 6×6 board for two to four players. Four in a row wins: across, up and down, or on a slant.',
        'Take turns marking one empty square. A full board with no line is a draw.',
        'With the timer on, running out of time loses that turn.',
      ],
    },
    {
      title: 'Tips',
      items: ['In Modern, build two open lines at once. They can block one, not both.', 'With three or four players, watch everyone, not just the player after you.'],
    },
  ],
  gofish: [
    {
      title: 'Rules',
      items: [
        'Two players get 7 cards each; three or four players get 5. The rest is the pond.',
        'On your turn, ask one player for a rank you already hold (tap your cards, then tap the player).',
        'If they have any, they hand them all over and you ask again.',
        'If not, Go fish: draw one card. Draw the rank you asked for and you ask again; otherwise the turn passes.',
        'Four of a rank make a book, laid down at once.',
        'Out of cards? You draw one from the pond on your turn. Pond empty too? You sit out.',
        'When all 13 books are down, the most books wins. A tie shares the win.',
      ],
    },
    {
      title: 'Tips',
      items: ['Watch what others ask for: whoever asked for Kings still holds at least one King.'],
    },
  ],
  four: [
    {
      title: 'Rules',
      items: [
        'Two players take turns dropping a disc into one of seven columns. It falls to the lowest empty space.',
        'Line up four of your discs across, up and down, or on a slant to win.',
        'A full board with no four in a row is a draw.',
      ],
    },
    {
      title: 'Tips',
      items: ['The middle column is part of the most lines. Claim it early, and watch for two threats at once.'],
    },
  ],
  morris: [
    {
      title: 'Rules',
      items: [
        'Each player has nine pieces. First take turns placing them on empty points.',
        'Then move one step along a line to an empty point.',
        'Down to three pieces? You may fly to any empty point.',
        'Three in a row on a line (a mill) lets you take one of their pieces. Pieces in a mill are safe unless all their pieces are in mills.',
        'You lose with fewer than three pieces or no legal move. 100 moves with nothing taken is a draw.',
      ],
    },
    {
      title: 'Tips',
      items: ['A piece that can slide in and out of a mill every turn takes a piece every other move.'],
    },
  ],
  go: [
    {
      title: 'Rules',
      items: [
        'Black plays first. Take turns placing a stone on an empty point.',
        'A stone or group with no empty neighbouring point is captured.',
        'You may not play a move that leaves your own group with no space (suicide), or that repeats the board from before your opponent’s last move (ko).',
        'The game ends when both players pass in a row.',
        'Score: your stones on the board plus empty areas only you surround. White gets 7.5 extra points (komi), so there are no draws.',
      ],
    },
    {
      title: 'Tips',
      items: [
        'Capture dead stones before passing — stones are not removed automatically at the end.',
        'Corners are easiest to claim, then sides, then the centre.',
      ],
    },
  ],
  cornered: [
    {
      title: 'Rules',
      items: [
        'Each colour has 21 pieces. A colour’s first piece covers its corner.',
        'Every later piece must touch a piece of the same colour at a corner — never along a side.',
        'A colour that can’t fit any piece is out.',
        'When nobody can play, count the squares on your unplaced pieces. Lowest wins.',
        'Two players control two colours each; three players use three colours.',
      ],
    },
    {
      title: 'Tips',
      items: ['Play your big, awkward pieces early while there is room.', 'Head for the centre to keep your options open.'],
    },
  ],
  sketch: [
    {
      title: 'Rules',
      items: [
        'Each round one player draws a secret word; everyone else guesses.',
        'A short countdown, then 60 seconds to draw.',
        'The first right answer ends the round: 10 points to the guesser, 5 to the drawer.',
        'Guessed in the first 30 seconds? Both get 5 more.',
        'Skipping your word costs the drawer 5 points.',
        'Everyone draws twice.',
      ],
    },
    {
      title: 'Tips',
      items: ['Draw the big shape first, then details. No letters or numbers.'],
    },
  ],
  imposter: [
    {
      title: 'Rules',
      items: [
        'Everyone picks a character. Each round, everyone sees the same secret word — except the imposter.',
        'Take turns giving a short clue that shows you know the word, without saying it.',
        'Then vote, in secret, for who you think the imposter is.',
        'Imposter not caught: imposter +2. Caught: they get one guess at the word from six choices. Right: imposter +2. Wrong: everyone else +1.',
        'Highest score after the last round wins.',
      ],
    },
    {
      title: 'Tips',
      items: [
        'Crew: be vague enough that the imposter can’t work out the word, but clear enough to prove you know it.',
        'Imposter: listen to the first clues, then give something that fits them all.',
        'On one screen, look away when someone else is checking their secret.',
      ],
    },
  ],
  mystery: [
    {
      title: 'Rules',
      items: [
        'Everyone is a suspect with public traits: shoes, something they wear, and which hand they use.',
        'Secret roles: one Killer, one Detective, everyone else a Witness. With 7 or more players the Killer has an Accomplice.',
        'Night: search a place for evidence. The Killer can plant fake clues, and later silence a player (from round 2, or round 3 with fewer than 6 players). The Detective can lab-test a card.',
        'Day: share a card and say something. Then vote. The most votes (no tie, more than the abstentions) sends someone to jail and reveals their role.',
        'Jail the Killer to win. The Killer wins if the case is open after round 5, or if the town shrinks to the size of the Killer’s team.',
      ],
    },
    {
      title: 'Tips',
      items: [
        'Genuine evidence describes the Killer’s traits. Match the clues to the suspects’ icons.',
        'Alibis clear people. Red herrings are real, but have nothing to do with the murder.',
        'Planted evidence looks real. Two clues that disagree? One of them is fake — ask the Detective.',
        'Killer: frame someone whose traits match your fake clue, and don’t be the one who never shares.',
      ],
    },
  ],
};

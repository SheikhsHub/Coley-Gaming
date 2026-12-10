# Game Night Suite — Build Brief for Claude Code

## 1. What we are building
A private web app with seven classic in-person games made digital. Playable on phones, laptops and a large shared screen (one-screen play), and remotely (each player on their own device, joining a room by code or link). Private use for one family and friends group; not for sale.

Build order, easiest first. Finish, test and refine each game before starting the next:

1. Foundation (lobby, rooms, sync, shared features)
2. Ultimate Tic Tac Toe
3. Checkers (Classic and Modern)
4. Nine Men's Morris
5. Go
6. Sketch It (drawing and guessing)
7. Cornered (corner-touching tile game for up to 4)
8. Spades (the headline game; most complex, built last)

Out of scope for this release: chess (played elsewhere), Stratego (possible later release).

## 2. Technical approach
- Web app, mobile-first and responsive: React + TypeScript + Vite.
- Supabase for sign-in, game rooms and live move syncing (Realtime). Use Supabase only; do not add Firebase.
- Host the site on Vercel (free tier).
- If the Supabase connector is available in the session, use it to create tables and policies directly. Otherwise, write the setup SQL to a single file and give the owner plain steps to run it and paste in the project URL and public key.
- Never commit secret keys. Use environment variables. Turn on Row Level Security for every table.
- Polished 2D, not 3D. Smooth animations (pieces sliding, cards dealt across the table).
- Game rules live in pure, testable logic modules, separate from the screens, so the same rules run for one-screen play, remote play and the computer opponent.
- Write automated tests for every game's rules (legal moves, captures, scoring, win detection).

## 3. Shared features (apply to every game unless stated)
- **Lobby:** Spades featured at the top; other games in a grid below. Tap a game → choose players → play on this screen, or create a room and share a code/link.
- **Players:** 1–4 depending on the game. Empty seats can be filled by the computer.
- **Computer opponent:** two levels only, **Simple** and **Challenging**, in every game.
- **Player icons:** each player picks an icon and a colour. Starting set: crown, blow dryer, book, basketball, X, O. Make the set easy to extend.
- **Turn timer:** 15 seconds per turn. When it runs out, the player loses that turn (no automatic move). Room host can switch the timer off for learning games (assumption — confirm with owner).
- **Sound effects:** on for moves, captures, mine explosions, wins; mute toggle.
- **How to play:** every game has a short interactive tutorial. Nine Men's Morris, Go, Cornered and Spades need guided practice, because the group has never played them.
- **Reconnects:** a player who drops can rejoin the room and the game resumes.

## 4. Look and feel
- **Lobby and Spades table (lead screens):** yellow, grey, pink and white together. Warm, inviting, premium.
- **Other games:** each gets its own bright, inviting colour theme so they feel distinct.
- Large tap targets for phones; readable from across a room on the big screen.

## 5. Fair-play system for hidden mines (Ultimate Tic Tac Toe and Modern Checkers)
1. Mines are placed at random but spread equally (same count per region), so no area is safer for any player.
2. The mine map is fixed before the first move and cannot change.
3. At game start, show a short lock code: a SHA-256 hash of the mine map plus a random secret.
4. At game end, reveal the full mine map and the secret, and show that they reproduce the lock code.
5. In remote games, generate the map on the server side (Supabase function), not on a player's device.

## 6. Game specifications

### 6.1 Ultimate Tic Tac Toe
**Two-player mode (nine-board):**
- Nine small 3x3 boards inside a 3x3 big board (81 squares).
- The square you play in decides which small board your opponent must play in next. If that board is won or full, they may play anywhere.
- Win a small board with three in a row; it becomes yours on the big board.
- **Win:** three small boards in a row on the big board. **Tiebreak:** most small boards won.
- **Mines:** one hidden mine per small board (nine total).

**Three-to-four-player mode (big grid):**
- One large grid (10x10 suggested); four in a row wins.
- Mines spread equally across the grid's regions.

**Trap effects (random, one per mine triggered):**
1. Flip a square to the other player (in 3–4 player mode: to the next player in turn order).
2. Skip the player's next turn.
3. Wipe out a mark (remove one of that player's marks).
Each trap gets its own animation and sound.

### 6.2 Checkers
- **Classic:** standard American rules on an 8x8 board. Captures are compulsory; multi-jumps allowed; kings move one square diagonally, forwards and backwards.
- **Modern:** same rules plus hidden traps, spread equally and covered by the fair-play system. A trap does one of:
  1. Remove the piece that lands on it.
  2. Freeze the piece for one turn.
  3. Send the piece back to its starting row.
- No lucky squares or instant-king squares.
- Two players.

### 6.3 Nine Men's Morris
- Classic rules only. Two players, nine pieces each.
- Three phases: placing, moving, flying (at three pieces).
- Forming a mill (three in a row on a line) removes one opponent piece.
- Win when the opponent has two pieces or cannot move.
- Guided tutorial required.

### 6.4 Go
- Classic rules only. Two players.
- Board sizes: 9x9 (default), 13x13, 19x19.
- Capturing, ko rule, passing, end of game by two passes, area scoring with komi.
- Guided tutorial required.

### 6.5 Sketch It (drawing and guessing)
- One player draws on their device; everyone else types guesses.
- Points for the fastest correct guess; the drawer earns points when someone guesses correctly.
- Round timer for drawing (60 seconds suggested; confirm).
- Works best remote; on the big screen, the drawer uses their phone and the drawing shows on the big screen.
- **Word packs:**
  1. 90s nostalgia: Game Boy, Tamagotchi, pager, Walkman, Blockbuster, dial-up internet, Super Soaker.
  2. Cookout and family: grandma, the uncle on the grill, the potato salad nobody trusts, folding chairs, the kids' table.
  3. Modern life: Ozempic, Ring doorbell, air fryer, group chat, Uber, self-checkout.
  4. Our crew: blow dryer, salon chair, lace front, college dorm, slam dunk.
  5. Jamaican yard: jerk chicken on a drum grill, ackee and saltfish, beef patty, bun and cheese, slamming a domino, dutch pot, sorrel at Christmas, packed route taxi, Red Stripe, cricket.
  6. Black American classics: Soul Train line, family reunion T-shirts, durag, hot comb on the stove, Sunday dinner, HBCU marching band, Electric Slide, step show.
  7. Custom: players add their own words before a game.
- Expand each pack to at least 40 drawable words in the same spirit.

### 6.6 Cornered (corner-touching tile game)
- Classic rules only. Up to four players on a 20x20 board, 21 pieces each.
- First piece covers the player's corner. Each new piece must touch at least one of the player's own pieces at a corner, and never along a side.
- Score by squares left unplaced; lowest remaining wins.
- Rotating and flipping pieces must feel smooth on a phone (drag, tap to rotate, button to flip).
- Do not use the name or branding of the original commercial game.
- Guided tutorial required.

### 6.7 Spades (headline game)
Use classic cookout rules, as commonly played in Black American households, so anyone who learns here can sit down at a real table.

- Four players, two teams; partners sit across.
- **Card order (high to low trump):** Big Joker, Little Joker, Deuce of Spades, then Ace of Spades down.
- Two 2s are removed to make room for the Jokers. Default: 2 of clubs and 2 of hearts. Make this a house-rule setting, because tables vary.
- **Bidding:** each team must bid at least four books ("the board").
- Spades cannot be led until spades are broken (someone has cut with one).
- **Nil:** +/-100. **Blind nil:** +/-200.
- **Bags:** every ten overtricks costs the team 100 points.
- **Reneging:** penalty of three books to the team.
- **Game:** first to 500 wins; a team at -200 loses.
- Computer partners/opponents fill empty seats (Simple and Challenging).
- **Teaching (most important part):**
  1. A full interactive walkthrough: a guided practice hand that pauses and explains each step as the player acts — card order, how to count books and bid, when you can cut, nil, bags, reneging, scoring.
  2. Worked examples of scoring after a hand.
  3. A "why" hint button during practice games.
  4. A slot for a recommended YouTube explainer video (owner to choose the video; do not invent a link).
- Settings for common house rules (which 2s are removed, bag penalty, game target).

## 7. Definition of done (each game)
1. Rules logic passes automated tests, including edge cases.
2. Playable on one screen, on a phone, and remotely across two devices.
3. Computer opponent works at both levels.
4. Timer, icons and sounds work.
5. Tutorial walks a first-time player through a complete game.
6. Tested by the owner's group; fixes made before moving to the next game.

## 8. Working rules for Claude Code
- Work in the build order above. Report at the end of each game: what was built, what was tested, what was not tested.
- Ask before anything that costs money, changes account settings, or deploys publicly.
- Keep it simple. Do not add features that are not in this brief without asking.

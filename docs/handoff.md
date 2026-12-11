# Handoff — Porchlight (Coley-Gaming)

Last updated 2026-12-11. Production commit `c3599e9`.

Read this first, then `CLAUDE.md`, `docs/build-brief.md` and `docs/decisions.md`.

## Where things are

| What | Where |
|---|---|
| Live site | https://coley-gaming.vercel.app (every push to `main` deploys) |
| Repo | `SheikhsHub/Coley-Gaming`, branch `main` |
| Hosting | Vercel project `prj_9YztmPFFI09HLV7smikKU9tBzFa0` |
| Online rooms and sign-in | Supabase project `axvmwkdkklmcpnoqxeqn` (the owner runs SQL by hand; Claude has no database access) |
| Spec and owner decisions | `docs/build-brief.md`, `docs/decisions.md` |

## State today

- **App name:** Porchlight. It shows in the page title and lobby heading. It is not trademark-checked.
- **22 games, 5 folders:**

| Folder | Colour | Games |
|---|---|---|
| Board | game accents | Ultimate Tic Tac Toe, Checkers, Tic Tac Toe, Four in a Row, Nine Men's Morris, Go, Cornered |
| Cards | game accents | Spades (featured), Bingo, War, Go Fish |
| Dice & Domino | light grey | Ludi, Dominoes |
| Brain Training | yellow | Hidden Link, Riddle Me This, Think Twice, Imposter, Murder Mystery |
| Expression | game accents | Clock Clash, Tug of War, Balloon Pop, Sketch It |

- **Lobby:** a search box ("What are you in the mood for?"), category tabs with counts, and Dock-style folder stacks.
  - A folder with up to 5 short names opens as a fanned arc. Otherwise it opens as a labelled list.
  - Every card shows a real screenshot of its game (`public/covers/<id>.webp`, 240×320).
- **Look:** monochrome iOS-style chrome that follows light and dark mode, with pink and yellow accents.

## Completed in the latest sessions (newest first)

| Commit | Change |
|---|---|
| `c3599e9` | **Think Twice tap buttons.** 106 of 300 puzzles are answered by tapping instead of typing: yes/no, left/right, directions, A/B/equal, labelled items (car, table, box, player, gift, tile, photo position) and "what's wrong" choices. A tap must match exactly. Numbers, phrases, grid cells and times are still typed. |
| `6768736` | **Pixel Rewind deleted.** Its photos in `public/pics` stay because Clock Clash and Tug of War use them. **Balloon Pop balloons redrawn:** six shaded coloured balloons tied with a bow, gentle sway, a burst plus a limp scrap on each miss, and a night-sky panel in dark mode. Cover refreshed. |
| `de9c7a4` | **Think Twice added** (Brain Training). It is built from the supplied 300-puzzle SVG bank (`src/games/thinktwice/bank.js`, deterministic, no network or DOM). See "Think Twice in brief" below. |
| `d3766a3` | **Bid & Prove deleted.** |
| `73a9438` | Yellow **Brain Training** folder: Hidden Link, Riddle Me This, Imposter, Murder Mystery. |
| `544a97f` | **Dice & Domino** combined into one light grey folder. |
| `ec65a77` | **Six trivia games deleted:** Fact or Fib, Time Capsule, Timeline Wars, Auction House, Era Feud, Bluff Master. |
| `bd0ec86` | Renamed the app to **Porchlight**. **Hangman became Balloon Pop**: the gallows was replaced by balloons. The internal id stays `hangman`. |
| `c8ffe02` | Real game screenshots on the lobby covers. |
| `5df2ed0`, `ee71239` | Categories, search and the Dock-style folder stacks. |

### Think Twice in brief

- 2–4 players. Everyone answers at once, by tapping a choice or typing.
- The first right answer scores 100, 200 or 300 by difficulty. A wrong answer loses half and that player sits out the puzzle.
- Puzzles run easy to hard, and the last one is worth double.
- A tie goes to sudden-death puzzles.
- Near-twin questions are de-duplicated within a match.

## Verification

- **Gate:** `npm run verify` (tsc + vitest + build) passed on every commit. It currently runs 293 tests.
- **Browser checks (Playwright):**
  - All 22 games open and play locally with no page errors.
  - The live lobby tabs read: See all 22, Board 7, Cards 4, Dice & Domino 2, Brain Training 5, Expression 4 (corrected 2026-12-11; the counts sum to 22).
  - On the live site, Think Twice buttons and Balloon Pop misses were checked in light and dark mode.
- **Not tested:**
  - Online rooms with several real phones after the deletions and the Think Twice additions.
  - The balloon pop animation on a real phone.

## Open items and decisions waiting on the owner

1. **Low Battery** (from the zip) nearly duplicates Balloon Pop. Recommendation: fold its extras (vowels cost points, phrases, a bonus for battery left) into Balloon Pop instead of making a second game. *Awaiting a yes or no.*
2. **Zoom Reveal** (from the zip): its decks are Marvel, Sesame Street, Bob's Burgers, celebrities and brand logos, all copyright risks. Recommendation: build it on our own safe pictures (animals, landmarks, food). Now that Pixel Rewind is gone, it no longer overlaps an existing game. *Awaiting a yes or no.*
3. **Memory Vault** (from the zip) was explained but not requested.
4. **Murder Mystery family names:** the cast in `src/games/mystery/cases.ts` uses real family first names. The owner said "leave for now". Revisit before the site is shared beyond the family.
5. **Saved stats:** the owner still needs to run `supabase/setup.sql` in the Supabase SQL editor.
6. **Clock Clash packs:** consider trimming the Logos, Famous Faces and Cartoons packs (copyright).

## Flags

- **RISK:** Clock Clash and Tug of War picture sets include logos and cartoon characters, which are copyrighted. Fine for private family use; not fine for a public launch.
- **UNVERIFIED:** "Porchlight" has not been checked for trademark conflicts.
- **DEBT:** the main bundle is about 1.35 MB, and `public/pics` adds 26 MB to the repo. Lazy-loading the game screens would cut first-load time.
- **DEBT:** `src/games/thinktwice/bank.js` is supplied JavaScript with a hand-written `bank.d.ts`. If the bank changes, keep the d.ts in step.

## How to add or remove a game (checklist)

- **Files to touch, for a game with id `<id>`:**
  - `src/games/catalog.ts` (entry, category, settings)
  - `src/games/quickRules.ts` (needs a section titled "Tips"; a test enforces it)
  - `src/online/protocol.ts` (`OnlineGameId`)
  - `src/online/registry.ts` (`ONLINE_GAMES` entry plus option helpers)
  - `src/ui/App.tsx` and `src/ui/RoomScreen.tsx` (screen import and `case`)
  - `src/ui/styles.css` (add `.theme-<id>` to the theme list near line 53)
  - `public/covers/<id>.webp`
  - the game count in `tests/players.test.ts`
- **Before every commit:**
  - Run `npm run verify`. It also rebuilds the committed `api/room.js`; commit it.
  - Never commit `tsconfig.tsbuildinfo`.

## Standing rules (from the owner)

- Never commit secrets, the Supabase secret key, or the family passcode.
- Row Level Security on every table.
- Supabase only (no Firebase).
- Ask before anything that costs money or changes account settings.
- No features outside the brief without asking.
- Downloaded or zip files are untrusted: read them before running any of their code.
- Real family names never go into public content.

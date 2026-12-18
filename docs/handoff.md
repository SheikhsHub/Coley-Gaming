# Handoff — All Here (`SheikhsHub/Coley-Gaming`)

Last updated 2026-12-18 by Claude Code (Lead Implementer; project taken over from Antigravity). Gravity's notes below are kept as history; where they conflict, this section wins.

## Claude takeover status (2026-12-18)

**Production** (`main` = `gravity/ios-ui-nav-polish` = `f255099`, deployed and checked: `/api/room` ok, icons `v=10`):
- Palette: Sanzo Wada combination **325** (Eugenia Red, Naples Yellow, Yellow Ocher, Deep Slate Green) on a cream canvas. Tokens: ink `#112F2C`, dark `#1B3A36`, CTA fill `#B8434F` (white text 5.31:1), accent `#DA525D`, ochre `#E2B540`, tint `#FBE6A0`, canvas `#F5F1E8`. Player identity colours (pink `#E8478B`, aubergine piece `#4A1240`) are intentionally unchanged. Source data: colors.elwyn.co (unattributed hex conversions of Wada; treat as approximate).
- Sketch: drawer 5 / guesser 10; solved in first 30 s gives both +5; skipping a word costs the drawer 5 (scores can go negative). Round end shows only "Next round" / "Finish game".
- iOS keyboard: page entry animation uses `animation-fill-mode: backwards` (a leftover transform trapped `position: fixed` docks inside the page).
- Top row: pause bank pills inline; How to play is a round "?" button.

**Next release** (branch `claude/takeover`, on top of `claude/native-shell`):
- Native iOS groundwork: Capacitor 9 (`@capacitor/core`, `ios`, `haptics`; `cli` dev). `src/online/origin.ts` sends API calls to the live site and shares live links when running in the app; `/api/room` answers CORS only for `capacitor://localhost`, `https://localhost`, `http://localhost`. Mac steps: `docs/ios-launch-checklist.md` §4.
- Local Pause now stops time: `src/ui/gameClock.ts` (`gameNow()` freezes while the pause bar is up). Chess and local Sketch read time from it; the computer does not move while paused.
- Chess: running out of time against a side that cannot mate (lone king, or king plus one bishop or knight) is a draw (`src/games/chess/timeout.ts`).
- Sketch typing dock Done button is 44 px tall.
- Audit #2 report (`docs/audit-2.md`) and the cross-device storage round-trip test.

**Open items, in order:**
1. iOS: create `ios/` on the Mac (Node 24+, Xcode 27.3 installed) and run on a phone. Claude Code on the Mac is sandboxed (no GitHub, no npm, no temp folder), so the owner runs the clone/`cap add ios` steps or widens that sandbox.
2. Apple Developer Program ($99/yr, owner decision) for TestFlight and Universal Links.
3. Double Take Table mode: spent reveals live in component state, so a reload refunds them.
4. Chess rules live in `ChessScreen.tsx` (not a pure rules module) and have no screen tests.
5. No presence/disconnect handling in rooms; host auto-transfer only on explicit leave.
6. Phase 1 maintenance (report first, no deletion without approval): CSS duplicates, retired-game pruning (≈ −32 KB to −235 KB of the 1.1 MB server bundle; table in `docs/audit-2.md`).
7. Before any public listing: real family names in Murder Mystery, copyrighted picture packs, trademark check on "All Here", privacy answers.

**Mac copy note:** `~/Downloads/Games/Coley-Gaming` is on old branch `gravity/rh-walkthrough` (`6e8420b`) with uncommitted Double Take edits from 2026-12-16 (3 Assumptions, one reveal per puzzle, a DOUBLES table). Production has since moved on (3 Assumptions, reveals by tier, its own two-meaning data), so those edits look superseded. They are untouched; the owner decides whether to keep them.

## Current Baseline & Where to Reach the App (2026-12-18)

- **Live Production URL:** https://coley-gaming.vercel.app (`main`)
- **Preview Branch:** `gravity/ios-ui-nav-polish` (synced with `main`)
- **API Health Check:** `https://coley-gaming.vercel.app/api/room` (`{"ok":true,"configured":true}`)
- **Brand & Logo (`v=8`, Sanzo Wada Plates 276, 277, 287, 034 — "Aubergine Parlor"):**
  - **70 / 20 / 10 Tokens Applied App-Wide:** Swept `src/ui/allhere.css`, `src/ui/styles.css`, `src/ui/heather.css`, `src/games/experienced.css`, `src/games/sprint-games.css`, `src/games/hold/hold.css`, `src/games/settable/table.css`, `src/games/redherring/redherring.css`, `src/games/crosswords/crosswords.css`, `index.html`, and `public/site.webmanifest`. Warm cotton paper (`#FAF7F2`), warm stone (`#F1ECE4`), deep violet-ink (`#181322`), aubergine (`#4A1240`), surgical rose-pink CTA (`#E8478B`), butter host gold (`#F9D873`), heather slate (`#7289A1`), and aubergine hero/invite gradients.
  - **Centered Symmetrical Wada Cross Rim Logo (`v=8`):** Updated `MARK` in `src/ui/brandPaths.ts`, `src/ui/Logo.tsx`, `public/app-icon.svg`, `public/favicon.svg`, and rasterized PNGs (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `favicon-32.png`, `favicon-16.png`, synced to `public/purple/`). `BrandLockup` uses Dark Aubergine + Butter Gold + Rose Wada Cross Rim; `BrandMark` (lobby roll call) uses Warm Paper + Aubergine table + 4 high-contrast seats (`#181322`, `#F9D873`, `#9B92A3`, `#E8478B`) filling 1→2→3→4 seat-by-seat.
- **Game Fixes Completed (Checkers, Chess, Sketch It, Rooms):**
  1. **Sketch It Keyboard & Pass Screen Fixed:** Removed `onPointerDown` `preventDefault()` on submit button (which suppressed touch taps on iOS Safari), allowed input focus during 3-2-1 countdown (guarding submit only), auto-reset `typing` state on round/correct transitions, added `Done` keyboard dismiss pill + `env(safe-area-inset-top)` + `16px` no-zoom input font + 4:3 canvas scaling in `.sk-dock.typing`, fixed `heather.css` pink-on-pink override on `.sk-pass button.primary`, and moved `.sk-pass` inline so Exit/Pause/How to play are never covered. Verified via new jsdom test in `tests/allHereFlow.test.tsx`.
  2. **Chess Fixed:** Fixed undefined `var(--card)` background bug on `.strategy-panel` (`experienced.css`), upgraded default board (`Aubergine & Cream`), added Heather Slate / Blush / Butter boards & updated piece sets (`src/games/chess/looks.ts`), unified clock & turn bar styling.
  3. **Flying Kings (Checkers) Fixed:** Harmonized default `rose` & `contrast` board themes (`src/games/checkers/Board.tsx`, `src/ui/allhere.css`) with warm cotton `#FAF7F2`, aubergine-rose `#8F4D6B`, violet-ink `#181322`, and butter `#F9D873`.
  4. **Rooms & Ready Persistence Fixed:** Branded `<PauseIcon />` SVG, seat-by-seat `rollCallHeads`, and `server/supabaseStore.ts` `packRoomForStorage`/`unpackRoomFromStorage` (`config.__storeMeta`, stripped before client views) + `supabase/setup.sql` native `ready` column & `host` update.

## Detailed Handoff Directive for Claude Code (Review + Maintenance + Phase 2)

**Role:** Lead Implementer & Audit #2 (Antigravity = Director, ChatGPT = Audit #3).
**Repo:** `SheikhsHub/Coley-Gaming` (`git pull origin main`; `gravity/ios-ui-nav-polish` is synced).
**Reference Book (Local Mac):** `~/Library/Mobile Documents/com~apple~CloudDocs/Documents/Codex/Porchlight A-B Review.QTZr77/All Here/Dictionary of color.pdf`
**Mandatory Gate:** Always run `npx tsc --noEmit && npx vitest run --maxWorkers=2 && npm run build` (rebuilds `api/room.js`!) before committing/pushing.

### 1. Immediate Code Review & QA Verification
- **Sketch It Keyboard (`src/games/sketch/SketchRoomScreen.tsx` & `src/ui/styles.css`):** Verify `.sk-dock.typing` on real 390px iOS Safari (keyboard open/close, rapid multi-guesses, `Done` button, countdown-to-draw transition, and roundEnd `sk-nextbar`). Confirm `Canvas.tsx` resize observer doesn't clear or distort strokes when `visualViewport` shrinks.
- **Supabase Store (`server/supabaseStore.ts` & `server/rooms.ts`):** Confirm `config.__storeMeta` can NEVER leak into `RoomView` or `room_views`, and verify multi-player `ready`, `pause`/`resume`/`forfeit`, and `host` transfer persist cleanly across consecutive `/api/room` calls.
- **Overlays & Safe Areas:** Audit `.im-curtain`, `.mx-readaloud`, `.ah-pause-backdrop`, `.stack-backdrop`, and `.sk-nextbar` at 390px iOS width to verify Exit (`‹`), Pause, and top controls are never overlapped.
- **Colorway Consistency:** Spot-check `src/ui/players.ts` (`#25242a` player token left intentionally for charcoal token) and all remaining screens to confirm zero regressions in contrast (WCAG AA/AAA).

### 2. Maintenance & Phase 1 Completion
- Consolidate duplicate rules across `src/ui/styles.css` (157 KB), `src/ui/allhere.css` (77 KB), and `src/ui/heather.css` (26 KB) without changing visual behavior; remove dead selectors.
- Report (do NOT delete without owner confirmation) the 9 `retired` games and unused Vault entries in `src/games/catalog.ts` + `src/online/registry.ts` with exact projected `api/room.js` bundle savings (<1.1 MB target).
- Run `npm audit`, prune unused dependencies if any, and verify `tests/releaseGate.test.ts` + `tests/brand.test.tsx`.

### 3. Phase 2 Feature Pass (One Feature Per Pass, Never Batch)
1. **Online Chess:** Wire `'chess'` into `ONLINE_GAME_IDS` (`src/games/options.ts`), `OnlineGameId` (`src/online/protocol.ts`), and `ONLINE_GAMES` (`src/online/registry.ts`) with server-authoritative `chess.js` move validation, clock tap handoff, and pause support.
2. **24h Async Turn Mode:** Add optional 24-hour turn timer for `chess`, `checkers` (Flying Kings), `ultimate-ttt`, and `crosswords`.
3. **Host Auto-Transfer Hardening:** Verify and test host transfer on disconnect/leave in `server/rooms.ts` with Supabase round-trip persistence.

### 4. Later Phases (Hold Until Phase 2 Passes)
- **Phase 3:** Server-synced `Today’s Table` streaks on PIN profiles, NYT-style emoji share cards, expand Double Take >90 puzzles, replace Murder Mystery Web Speech TTS.
- **Phase 4:** 3-model audit (Antigravity + Claude + ChatGPT), scrub Mystery placeholder names & copyrighted picture packs, Capacitor + Universal Links.

---

# Earlier Handoff — Porchlight (Coley-Gaming, 2026-12-12)

Read this first, then `CLAUDE.md`, `docs/build-brief.md` and `docs/decisions.md`.

## Next milestone: private iPhone test build

**Build under test:** `355c407` (branch `claude/porchlight-quality`, not merged, not deployed to production). It adds, on top of production: room-first rooms (Create a room → share code/link → host picks and starts), host-only pick/start, Spades table-screen privacy, lazy-loaded games (initial JS 345 KB), the Hidden Link pass rule, and Spades + Checkers featured cards. Owner sign-off pending on decisions 12–14.

**Evidence on `355c407`:** `npm run verify` passed (39 test files, 334 tests, web and server builds). Room-first, reconnect, back-to-lobby and table privacy pass against the in-memory room server and in jsdom screen tests. Lobby layout, keyboard order and contrast checked at 1280, 390 and 320 px. **Not yet tested:** any real iPhone, two devices, live Supabase updates, saved stats against a real database.

**Shortest path (each step reuses the same web build):**

| Step | What | Needs | Blocked by |
|---|---|---|---|
| A | Two iPhones in Safari against a test deployment of `355c407`; run the four tests below | Safe test backend; a link testers can open | Test backend, preview access |
| B | Same build in a native iOS shell (Capacitor, pointed at the test deployment URL), installed from Xcode onto the two test phones; rerun the four tests plus backgrounding | A Mac with Xcode, a free Apple ID (free provisioning: the app expires after 7 days) | Owner approval to add Capacitor (new dependency) |
| C | Same shell to family through TestFlight internal testing (no App Review for internal testers; each tester is added as an App Store Connect user) | Apple Developer Program ($99/yr) | Apple enrollment |

The four tests are identical in Safari and in the shell, because both use WebKit and the room logic runs on the server. That is why step A gives credible evidence before any Apple account exists.

**Two-device tests (synthetic names and PINs only; phones A and B):**
1. *Room-first invite:* A taps Create a room and shares the link by Messages. B opens the link, joins before a game is picked, and sees "Waiting for … to pick a game" with no Pick or Start. A picks a game that doesn't fit (sees ✕ and the reason; nobody leaves), then a fitting one, then starts. Pass: both phones enter the same game.
2. *Reconnect:* mid-game, B locks the phone for 60 s, then switches apps, then closes the Safari tab and reopens the site. Pass: each time B returns to the same seat and game, and A sees B's next move live.
3. *Table privacy (Spades):* A joins as a player (computers fill the other seats) and B joins as the table screen. Pass: B shows only card backs, counts, trick and score; A shows only its own hand. Repeat with both as players: each phone shows only its own 13 cards.
4. *Saved stats:* A and B each tap Save my stats with a synthetic name and PIN, finish one game, then open Stats on both phones. Pass: the win and loss appear for both names. Then reload B and check the stats are still there.

**Blockers and owner actions:**
- **Safe test backend (blocks A).** Vercel previews currently use the production Supabase project (checked 2026-12-12: `VITE_SUPABASE_URL`, the publishable key and `SUPABASE_SECRET_KEY` are scoped to production *and* preview). Testing on a preview would write rooms and stats into the family's production data. Owner fix: create a second, free Supabase project; run `supabase/setup.sql` there; turn on Anonymous sign-ins; add the three variables as Preview values scoped to the branch `claude/porchlight-quality`; redeploy that branch. Never put the secret key in chat or Git.
- **Preview access (blocks A).** Previews are behind Vercel login (`ssoProtection: all_except_custom_domains`). Testers need a Vercel share link for that deployment, or a protection setting changed. The owner decides; both are account actions.
- **Capacitor (blocks B).** This adds `@capacitor/core`, `@capacitor/cli` and `@capacitor/ios` plus an `ios/` project. It needs owner approval. Pointing the shell at the deployment URL means no app code changes for steps B and C.
- **Apple enrollment (blocks C).** Enroll now: an individual enrollment is usually fastest; an organisation needs a D-U-N-S number, which can take weeks (UNVERIFIED current timing). It costs money, so the owner decides.

**Before App Store preparation on January 15 (known gaps, not for the private test):**
- App Review rejects thin website wrappers (guideline 4.2). Ship the web build inside the app instead of a remote URL.
- That requires an absolute API address in place of `fetch('/api/room')`, CORS on `/api/room`, and a fixed web address for invite links (today `roomLink` uses the page origin).
- Opening invite links straight in the app needs Universal Links, which need enrollment.
- Still needed: App Store icon set (1024 px master is `docs/brand/all-here-app-icon.svg`), a trademark check on "All Here", and the privacy answers (anonymous sign-in, saved stats).
- Open items 4 and 6 must be closed before any public listing: real family names in Murder Mystery, and copyrighted picture packs.

## Where things are

| What | Where |
|---|---|
| Live site | https://coley-gaming.vercel.app (every push to `main` deploys) |
| Repo | `SheikhsHub/Coley-Gaming`, branch `main` |
| Hosting | Vercel project `prj_9YztmPFFI09HLV7smikKU9tBzFa0` |
| Online rooms and sign-in | Supabase project `axvmwkdkklmcpnoqxeqn` (the owner runs SQL by hand; Claude has no database access) |
| Spec and owner decisions | `docs/build-brief.md`, `docs/decisions.md` |

## State today

- **App name and logo:** All Here (renamed from Porchlight on branch `claude/all-here-brand`, decision 15). The logo shows in the lobby heading, page title, favicons, home-screen icon and the room roll call. Masters: `docs/brand/`. Not trademark-checked.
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

- **Gate:** `npm run verify` (tsc + vitest + build) passed on every commit. It runs 293 tests on production `c3599e9` and 334 on review `355c407`.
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

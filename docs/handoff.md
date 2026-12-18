# Handoff — All Here (`SheikhsHub/Coley-Gaming`)

Last updated 2026-12-18 (verified 77 test files / 637 tests passing, `api/room.js` rebuilt).

## Current Baseline & Where to Reach the App (2026-12-18)

- **Live Production URL:** https://coley-gaming.vercel.app (`main`)
- **Preview Branch:** `gravity/ios-ui-nav-polish` (synced with `main`)
- **API Health Check:** `https://coley-gaming.vercel.app/api/room` (`{"ok":true,"configured":true}`)
- **A/B Icon Routes:** `/purple/` (promoted to root default at `v=6`), `/pink/`
- **Latest Hotfix Pass (Game Mechanics & Lobby Polish):**
  1. **Pass Screen Overlay Fixed:** `.sk-pass` in `src/ui/styles.css` converted from `position: fixed; inset: 0` to an inline rounded card below `.play-bar` / `.ah-pause-dock` so Exit Room (`‹`), Pause, Pause Bank, and How to play are never covered. `SketchScreen.tsx` & `SketchRoomScreen.tsx` gate the secret word card until dismissed.
  2. **Branded Pause Icon:** Replaced iOS `⏸` emoji in `src/ui/PauseOverlay.tsx` and `src/ui/RoomScreen.tsx` with a crisp pink-accented SVG `<PauseIcon />` matching All Here geometry.
  3. **Seat-by-Seat Room Logo Fill:** Updated `rollCallHeads` in `src/ui/Logo.tsx` to light heads 1-by-1 as players enter (`1->1`, `2->2`, `3->3`, `4+->4`, and `4` when full), fixing `2 / 8 seats` showing only 1 lit seat.
  4. **Ready State Persistence Fixed (Critical Server Bug):** `supabase/setup.sql` (`cg_load_room` / `cg_save_room`) previously dropped `member.ready`, `pauseBanks`, `paused`, `forfeitedSeat`, `departed`, and host transfers on every save—causing Player B hitting Ready to wipe Player A's Ready. Fixed immediately with zero SQL migration needed via `packRoomForStorage` / `unpackRoomFromStorage` (`config.__storeMeta`, stripped before client views) in `server/supabaseStore.ts` + native `ready` column & `host` update in `supabase/setup.sql`, rebuilt into `api/room.js`, and covered by a regression test in `tests/readyPause.test.ts`.
- **Earlier 2026-12-18 Updates:** Double Take (`DT-XXX`, 3 Assumptions, 1/2/3 reveals, `Shuffle | Deselect | Reveal | Verify`, tier miss banners, folded `Details`), Sketch It (3-2-1 countdown, 10/12/Point Race 100, 1–2 word prompts, active Theme bar), Chess & UTTT reinstated, Flying Kings + Four Drop Out, yellow Host + formal `You’re Invited` card, global tiers `Rookie / Experienced / Grandmaster`, Purple icon promoted to root (`v=6`), Dock fanned-arc restored.

## Directive for Claude Code (Review + Maintenance + Next Phase)

**Role:** Lead Implementer & Audit #2 (Antigravity = Director, ChatGPT = Audit #3).
**Repo:** `SheikhsHub/Coley-Gaming` (`main` & `gravity/ios-ui-nav-polish` synced). Always run `npx tsc --noEmit && npx vitest run --maxWorkers=2 && npm run build` (rebuilds `api/room.js`!) before pushing.

### 1. Immediate Code Review & Verification
- Audit `server/supabaseStore.ts` (`packRoomForStorage` / `unpackRoomFromStorage`) and `server/rooms.ts`: verify `__storeMeta` can never leak into `RoomView` or `room_views`, and verify `pause` / `resume` / `forfeit` + `ready` survive multi-device Supabase round-trips cleanly.
- Audit all other full-screen / `position: fixed` overlays across games (`.im-curtain`, `.mx-readaloud`, `.sk-dock.typing`, `.ah-pause-backdrop`, `.stack-backdrop`) on 390px iOS viewports to ensure Exit Room (`‹`), Pause, and top controls are never overlapped or trapped.
- Check `src/ui/styles.css` vs `src/ui/allhere.css` vs `src/ui/heather.css` for conflicting `.primary` / `.play-bar` / button overrides.

### 2. Maintenance & Phase 1 Completion
- Consolidate duplicate rules across `src/ui/styles.css` (157 KB) and `src/ui/allhere.css` (77 KB) without changing visual behavior; remove dead selectors.
- Flag (do not delete without owner confirmation) the 9 `retired` games and unused Vault entries in `src/games/catalog.ts` + `src/online/registry.ts` with exact bundle savings for `api/room.js` (<1.1 MB target).
- Run `npm audit` / check unused dependencies and verify `tests/releaseGate.test.ts` + `tests/brand.test.tsx`.

### 3. Next Feature Pass (Phase 2 — Online & Resilience)
- Wire `'chess'` into `ONLINE_GAME_IDS` (`src/games/options.ts`), `OnlineGameId` (`src/online/protocol.ts`), and `ONLINE_GAMES` (`src/online/registry.ts`) with server-authoritative move validation and clock tap.
- Add 24-hour Async turn mode for `chess`, `checkers` (Flying Kings), `ultimate-ttt`, and `crosswords`.
- Harden automatic Host transfer on disconnect/leave in `server/rooms.ts` (now persisted via `supabaseStore.ts`).

### 4. Later Phases (Do Not Start Until Phase 2 Passes)
- **Phase 3:** Server-synced `Today’s Table` streaks on PIN profiles, NYT-style emoji share grids, expand Double Take >90 puzzles, replace Murder Mystery Web Speech TTS.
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

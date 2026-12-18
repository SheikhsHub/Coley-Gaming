# Audit #2 — Claude Code (baseline `b1c579a`, 2026-12-18)

Scope: the directive in `docs/handoff.md` §1–2. This pass changes no app code. It adds one regression test (`tests/storeRoundTrip.test.ts`) and this report.

## Verdict

| Area | Result | Confidence |
|---|---|---|
| `__storeMeta` leaking to clients or `room_views` | **No leak** | High |
| Ready / Pause / Resume / Forfeit / Host-on-leave across devices | **Holds**, even on the oldest SQL shape | High (simulated store; no live database run) |
| Host transfer when the host **disconnects** without leaving | **Not handled at all** | High |
| Overlays at 390 px | Two overlays cover the top controls by design; no trap | Medium (CSS and computed styles only, no game flow driven) |
| CSS conflicts | **Confirmed: heather.css turns four intentionally styled buttons pink**, including a pink-on-pink Sketch pass button | High (computed in Chromium) |
| Duplicate CSS | Only 3 truly identical rules; 145 selectors are partial overrides | High |
| `npm audit` | 0 vulnerabilities (prod and dev) | High |
| Unused dependencies | None | High |
| Gate on `b1c579a` | tsc, 77 files / 637 tests, build: pass. With the new test: 78 / 638 | High |
| Live API | `GET /api/room` → `{"ok":true,"configured":true}` | High |

## 1. Review of the recent hotfixes

### 1a. `__storeMeta` (server/supabaseStore.ts, server/rooms.ts, supabase/setup.sql)

- `packRoomForStorage` runs only inside `supabaseStore.save`, on the `p_room` argument. It does not mutate the in-memory room.
- The views come from `allViews(saved)` (rooms.ts:244), which is built from the unpacked room, so `config` in every `SeatView` is clean.
- `p_room.config` lands in `public.rooms.config`. Browsers have no rights on `rooms` (setup.sql:95 revokes all; only `room_views` is granted, with row-level security per seat).
- `unpackRoomFromStorage` strips the key on every load, so no later save can copy it into a view.
- **Proof:** `tests/storeRoundTrip.test.ts` takes two service instances (two phones on two function instances) through one store that mimics the oldest SQL. The store drops `ready`, freezes the `host` column at creation, and drops every non-column field. It asserts that no response and no `room_views` payload contains `__storeMeta`.

### 1b. Round-trips (same test)

Passes: Ready on both phones → Start → Pause on A, seen paused on B with `deadline: null` → Resume after 30 s charges A's bank exactly 30 s, and B sees it → second Pause runs out → B's `tick` settles a forfeit (`forfeitedSeat: 0`, winners `[1]`) → back to the lobby → host leaves → B becomes host and sees `departed: Ana`.

Remaining risks:
- **RISK (High): there's no disconnect handling.** Nothing in `server/` or `src/online/` tracks presence (no heartbeat or last-seen). If the host's phone dies, nobody can pick or start a game. Decision 14 already lists this as a known gap. It's Phase 2 work.
- **RISK (Medium): one paused phone that dies costs the pauser the match** after the remaining bank runs out (up to 3 minutes). That matches the spec, but nobody else can end the pause early. Consider a "Resume for everyone" after 60 s.
- **DEBT:** `room_views` rows for seats that no longer exist (after a mid-game leave shrinks the seats) are never deleted. Row-level security means nobody can read them, so this is clutter, not a leak.
- **UNVERIFIED:** whether the live database runs the old or the new `setup.sql`. The code works with both. Only the owner can check this in the Supabase SQL editor.
- Concurrency: every write uses an optimistic version check (`cg_save_room ... where version = p_expected`) and retries 4 times (`mutate`, `leave`). `create` retries 6 times on a code clash. No lost-update path found. Under heavy contention a player sees "The room is busy. Try again."

### 1c. `position: fixed` overlays at 390 px

The floating top buttons (`.mute`, `.rules-btn` = sound and How to play) are `position: absolute; z-index: 10`. Exit (`‹`) and Pause sit in the normal page flow. Any fixed overlay with `z-index` ≥ 11 covers them.

| Overlay | z-index | Covers top controls? | Escape route | Verdict |
|---|---|---|---|---|
| `.im-curtain` | not fixed | No | — | OK |
| `.mx-readaloud` | 120, full screen | Yes. allhere.css:2533 also hides mute, rules and Pause | Its own **Close** button (top right) | OK solo. **Online Mystery: Pause is unreachable while the case is open** (low risk) |
| `.sk-dock.typing` | 60, full visual viewport | Yes, while the keyboard is open | Dismiss the keyboard | OK by design. Pause is unreachable while typing a guess |
| `.ah-pause-backdrop` | 130 | Yes: it is the pause modal | Resume / forfeit dialogs | OK. It sits above confetti (95) |
| `.stack-backdrop` | 70 | Lobby only (no play bar) | Tap outside | OK |
| `.sheet-backdrop` (rules) | 60 | Yes | Sheet close | OK |
| `.sk-nextbar`, `.room-toast` | 60 / 50, bottom | No | — | OK |

Not done: driving each game into these states on a real 390 px screen. Next step: one Playwright pass per overlay against `npm run dev`.

### 1d. Button and play-bar conflicts (styles.css → allhere.css → table.css → heather.css, in import order)

`html body button.primary:not(.dt-mini)` in heather.css has specificity (0,2,3). It beats every `.x .primary` (0,2,0) and `.x button.primary` (0,2,1) rule in the older files. Computed in Chromium at 390 px with all four stylesheets loaded:

| Rule (file:line) | Intended | Actual | Impact |
|---|---|---|---|
| `.sk-pass button.primary` (styles.css:1618) | white button on the pink pass card | **pink #E8478B on pink card #E8478B** | **Visible bug:** the button blends into the card. Only its white text shows |
| `.mx-readaloud .primary` (styles.css:1599) | yellow on dark | pink | Design drift. Readable |
| `.lb-row > button.primary` (styles.css:1299) | game accent | pink | Design drift |
| `.result-card .primary` (allhere.css:1716) | pink | pink | Redundant declaration |

Play bar: `padding-right` is 56 px (styles.css:192), then 180 px (allhere.css:106, together with `.setup-bar`), then **112 px final** (heather.css:38). The allhere value never applies. `.ah-pause-dock` keeps its own 180 px right padding (allhere.css:2599). This is worth checking on the narrowest phones.

Suggested fix (needs approval, one line each): raise those three rules above heather, for example `html body .sk-pass button.primary`.

## 2. Maintenance and Phase 1

### 2a. CSS duplication (parsed by selector + media query + declaration block)

| File | Rules | Exact duplicates within file | Same selector repeated within file |
|---|---|---|---|
| styles.css | 1,526 | 1 | 31 |
| allhere.css | 624 | 0 | 4 |
| heather.css | 153 | 0 | 0 |

- Selectors defined in **both** styles.css and allhere.css: **145**. Only **2** have identical blocks. The other 143 are partial overrides, so merging means folding each pair into one rule while checking that no rule of equal specificity sits between them.
- Dead class names: 112 CSS classes don't appear literally in the source. After removing names built from template strings, **69 candidates** remain (for example `bp-*`, `featured-*`, `table-dish-*`, `rh-help`, `rh-sound`, `sketch-categories`). Some are still built dynamically (for example `hl-c0…3`), so each one needs checking by hand before deletion.
- **COMPLEXITY:** the "no visual change" promise can't be kept without before-and-after screenshots. Recommended order: (1) remove the 3 identical rules, which is provably safe; (2) fold the 145 overrides one screen at a time behind a Playwright screenshot diff; (3) delete dead selectors after manual review.

### 2b. Retired and Vault games (report only, nothing deleted)

The catalog has 34 games: **9 retired**, **14 flagship** (`TOP_10_IDS`), **11 Vault** (`?vault=1`). The comment at catalog.ts:284 says "15 archived games", which is out of date.

Server bundle `api/room.js` = **1,108.5 KB** (above the 1.1 MB target by about 8 KB). Bytes per source come from a sourcemapped rebuild of the server bundle measured with source-map-explorer: 875 KB maps to source, and 233 KB is unmapped glue and line breaks. The projections scale by that ratio (×1.27), so treat them as ±10%.

| Retired game | Server KB (mapped) | Imported by (outside its own folder) | Safe to delete? |
|---|---|---|---|
| tug (mode of Think Twice) | **132.3** | screens.tsx, registry.ts | Only if Think Twice's Tug mode goes |
| riddles (mode of Think Twice) | 27.8 | screens, registry, **clockclash/packs.ts** (flagship) | No, until the Clock Clash riddle pack is moved |
| hangman (Balloon Pop) | 7.1 | screens, registry | Yes |
| go | 7.0 | App, RoomScreen, screens, registry | Yes |
| morris | 6.2 | screens, registry | Yes |
| ttt | 5.0 | screens, registry | Yes |
| war | 3.8 | App, RoomScreen, screens, registry, **hold/** (Vault Hold & Release) | No, until hold/ stops importing it |
| holdem, solitaire | 0 (client only) | App / screens | Yes (client savings only) |

Projected `api/room.js`:
- Delete the cleanly removable games (hangman, go, morris, ttt, holdem, solitaire): about **−32 KB → ~1,076 KB** (just meets the target).
- Also drop Tug mode and move the riddle pack: about **−235 KB → ~873 KB**.

Vault games by server weight (mapped KB): grammar 120.7, thinktwice 66.0, lowbattery 33.0, **hiddenlink 21.9 (the owner said keep Hidden Link)**, memoryvault 10.2, cornered 8.0, gofish 6.1, fivedice 4.5, bingo 3.9, stash 2.6.

**DEBT:** the server bundle pulls in `src/games/sketch/Canvas.tsx` and imports `react` / `react/jsx-runtime` at runtime. Something in the online registry reaches UI code. It works because `react` is a dependency, but the server shouldn't need it.

### 2c. Dependencies and gates

- `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities.
- All 4 runtime dependencies are used (`chess.js` only in the local Chess computer and screen). There is no Capacitor package: `src/ui/feedback.ts` uses `window.Capacitor` only if present, and `capacitor.config.ts` is unused until `npx cap add ios`.
- `tests/releaseGate.test.ts`, `tests/brand.test.tsx`, `tests/readyPause.test.ts`: 17 / 17 pass.

## 3. Phase 2 readiness (not started)

- `'chess'` isn't in `ONLINE_GAME_IDS`, `OnlineGameId` or `ONLINE_GAMES`.
- No async mode, no presence, no "Claim host".
- Disconnect host transfer needs a `lastSeen` per member, written on `view`/`tick`. That adds a write per poll unless it's throttled (for example at most one write every 20 s).

## Owner decisions needed

1. Approve the CSS fix for the pink-on-pink Sketch pass button (and the readaloud/leaderboard colours).
2. Pick a pruning tier: (a) clean 6 games, about −32 KB; (b) plus Tug mode and the riddle pack move, about −235 KB; (c) plus some Vault games.
3. Check which `setup.sql` the live database runs (SQL editor: does `cg_load_room` mention `'ready'`?).
4. Approve the Phase 2 order: host presence and transfer first, then online chess, then the 24 h async mode.

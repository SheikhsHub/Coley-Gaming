# All Here — Playtest & iOS Launch Checklist

## 1. Activate Supabase Tables (1-Paste SQL)
Open your **Supabase Dashboard → SQL Editor** and run both migrations (safe to re-run — all statements use `if not exists`):
1. `supabase/migrations/20261216_friend_groups.sql` — enables cross-device **Persistent Friend Groups ("Tables")** daily leaderboards.
2. `supabase/migrations/20261216_app_events.sql` — enables lightweight anonymous telemetry (which flagship games get played most, daily completion rates, room launches).

## 2. Two-Phone Playtest Checklist (Preview Branch)
Test on **two real phones** (at least one iPhone in Safari + "Add to Home Screen"):
- [ ] **Rich invite preview:** Text the preview link or a room invite in iMessage/WhatsApp and verify the branded **All Here** card (`og-card.png`) renders.
- [ ] **All Here intro logo:** Hard-refresh the lobby and watch the 4 seats arrive, expand, rotate 90°, rotate back, and pop the pink period.
- [ ] **First-tap iOS audio:** Tap any folder or game on iPhone and confirm sound unlocks on the very first tap with zero harsh buzzes.
- [ ] **Today's Table (3/3 solo loop):** Complete **Double Take** (3 Assumptions, 1/2/3 reveals by tier, `DT-001` badge), **Crosswise** (1-tap daily), and **Set the Table** — confirm the ring updates immediately on return without reloading.
- [ ] **Friend Table sync:** Create a Table on Phone A, share the link to Phone B, finish a daily puzzle, and verify both names & scores appear on both phones.
- [ ] **Live rooms:** Play one round each of **Spades**, **Dominoes**, **Sketch It**, and **Double Take (Table mode)** to test signature per-game sounds.

## 3. Promote Preview to Production (`main`)
Once playtesting feels great:
- Backup branches are already pushed (`backup/dine-in-dash-2026-12-16` and `backup/live-2026-12-14`).
- Open a PR from `gravity/ios-ui-nav-polish` → `main` (or merge locally and push `main`) to update `https://coley-gaming.vercel.app`.

## 4. iOS TestFlight / App Store Path (Capacitor)
Code side (branch `claude/native-shell`): Capacitor 9 is installed (`@capacitor/core`, `ios`, `haptics`; `cli` as a dev dependency). The web build ships inside the app (App Review guideline 4.2), so:
- API calls go to `https://coley-gaming.vercel.app/api/room` when running in the app (`src/online/origin.ts`), and the room server answers CORS only for the app's origins (`capacitor://localhost`, `https://localhost`, `http://localhost`).
- Invite, group and daily-puzzle links always use the live web address, so people without the app can open them.

On the Mac (needs Node 24+ for the Capacitor 9 CLI, and Xcode):
```bash
git fetch origin claude/native-shell   # review, then check out the reviewed commit
npm install
npx cap add ios        # once: creates the ios/ project (commit it)
npm run cap:ios        # build, copy into ios/, open Xcode
```
In Xcode: pick your team (a free Apple ID runs it on your own phone for 7 days), set the bundle ID `com.sheikhshub.allhere`, run on a plugged-in iPhone. TestFlight needs the Apple Developer Program ($99/yr).

Still to do before App Review: App Store icon set from the 1024 px master, launch screen, privacy answers (anonymous sign-in, saved stats), Universal Links so invite links open the app (needs enrollment), trademark check, and items 4 and 6 in the handoff (real family names, copyrighted picture packs).

## 5. Preliminary Brand / Trademark Notes (Not Legal Advice)
Before App Store submission, run an official search on [USPTO Trademark Search](https://tmsearch.uspto.gov/):
- **All Here:** No competing party/table-game app found on the App Store (an unrelated meditation app "AllHere Connect" exists in Health & Wellness).
- **Double Take:** Existing App Store apps include *"Double Take: Find Differences"* (spot-the-difference) and *"RC Double Take™"* (game-show puzzle). Because Double Take is a sub-game inside **All Here** rather than the standalone store title, risk is significantly lower — still worth confirming during your USPTO check.

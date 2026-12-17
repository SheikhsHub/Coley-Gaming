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
`capacitor.config.ts` and the native iOS Taptic Engine bridge in `src/ui/feedback.ts` are already wired. On a Mac with Xcode:
```bash
npm install @capacitor/core @capacitor/cli @capacitor/ios @capacitor/haptics
npm run build
npx cap add ios
npx cap sync ios
npx cap open ios
```
Then archive in Xcode and upload to **TestFlight**.

## 5. Preliminary Brand / Trademark Notes (Not Legal Advice)
Before App Store submission, run an official search on [USPTO Trademark Search](https://tmsearch.uspto.gov/):
- **All Here:** No competing party/table-game app found on the App Store (an unrelated meditation app "AllHere Connect" exists in Health & Wellness).
- **Double Take:** Existing App Store apps include *"Double Take: Find Differences"* (spot-the-difference) and *"RC Double Take™"* (game-show puzzle). Because Double Take is a sub-game inside **All Here** rather than the standalone store title, risk is significantly lower — still worth confirming during your USPTO check.

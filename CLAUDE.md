# Game Night Suite (Coley-Gaming)

Private family game web app. Read `docs/build-brief.md` (the spec) and
`docs/decisions.md` (owner decisions that override or fill in the brief).

- Stack: React + TypeScript + Vite; Supabase (only) for sign-in, rooms and
  Realtime; Vercel hosting. Never commit secrets; `.env` is ignored.
- Game rules live in `src/engine` / per-game rules modules: pure, no React, no
  DOM, no network, implementing `GameRules` (`src/engine/types.ts`). Rules for
  hidden information (mine maps, card hands) must run server side in remote play.
- `npm run verify` (typecheck + tests + build) must pass before every commit.
- Build order and definition of done: brief §1 and §7. Report at the end of
  each game: built / tested / not tested.
- Ask before anything that costs money, changes account settings, or deploys
  publicly. Do not add features outside the brief without asking.

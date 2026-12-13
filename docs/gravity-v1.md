# All Here Gravity V1

## Focus-group build

The 27-game suite uses the approved All Here B mark in the lobby, room roll call, browser icon and home-screen icon. Open Experienced Players next to Expression for Spades, Hold’em, Hold or Release and Chess.

- Hold’em uses play chips and pass-and-play. Two players get I Declare War from its game tile. Three or four get Hold or Release, with ten standard rounds or seven quick rounds.
- Chess is pass-and-play. Classic is untimed. Race offers 10 or 15 minutes per player. Press starts at five minutes and adds 30 seconds for a move plus 60 more for a capture. Tap the clock after a move in timed games.
- Use a room for supported games across phones. Anyone on the same Wi-Fi can open the beta address and enter the host’s code. Chess, Hold’em, and Hold or Release are shared-screen games in V1.
- This beta excludes the logo, cartoon, superhero and celebrity-photo packs. Memory Vault draws from animals, landmarks, food, everyday things and flags.

## Rebuild and run locally

Use Node 24 or newer and Docker. Install dependencies with `npm ci`. For a same-screen build, run `npm run dev`. With no Supabase settings, the room UI uses in-browser fixtures for development.

For device-to-device play, use a fresh Supabase CLI project. Run these steps in an empty directory beside the app. Use default local CLI ports and turn on anonymous sign-ins in the generated `supabase/config.jsonc`. Copy the app’s `supabase/setup.sql` into that project as `supabase/migrations/20261213000000_all_here.sql` before starting Supabase.

```sh
npx supabase@3.6.0 init
# Update config and add the migration, then start the isolated stack.
npx supabase@3.6.0 start -x studio,imgproxy,edge-runtime,logflare,vector,mailpit,storage-api
npx supabase@3.6.0 status
```

From the app directory, set the variables below using the **local** CLI output. Keep the server key in your shell or a private file.

```sh
export VITE_SUPABASE_URL=http://127.0.0.1:54321
export VITE_SUPABASE_SAME_ORIGIN=1
export VITE_SUPABASE_PUBLISHABLE_KEY='<local anon key>'
export SUPABASE_SECRET_KEY='<local service role key>'
npm run build
node tools/serve-beta.mjs
```

The local app is at `http://127.0.0.1:4190`. To use phones on Wi-Fi, set `BETA_HOST` to the host computer’s private LAN address before launching the server. Use the resulting link only on the test network.

## Asset notes

`public/covers/sketch-feature.webp` and `public/covers/sketch.webp` are crops of an image made with built-in ImageGen.

> Original wide cover for Sketch It, a family drawing and guessing game in the All Here game-night app. A real cream sketchbook on a butter-yellow table at a slight overhead angle, showing a bold playful marker doodle of a cat on a skateboard. One uncapped black felt-tip pen and a small coral accent. Place the sketch and pen on the right, with calm charcoal-toned negative space on the left for separately typeset UI. Tactile paper, soft natural light, simple recognizable shapes, full bleed, no text, no people, no logos. Landscape 3:2.

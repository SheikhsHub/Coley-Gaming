# Turning on online rooms

The site is live and the public Supabase values are already in Vercel. Three
owner steps remain. Together they take about 5 minutes.

## 1. Create the database tables (Supabase)

1. Open the Supabase project `coley-gaming` → **SQL Editor** → **New query**.
2. Paste the whole of `supabase/setup.sql` from this repository and click **Run**.
3. It should say "Success. No rows returned". Running it again is safe.

This creates four tables, each with Row Level Security on. Browsers can read
only their own seat's view of a game. The full game, including card hands
and mine maps, sits in a table no browser can read.

## 2. Add the server key (Vercel, not chat)

1. Supabase → **Project Settings → API Keys** → copy the **secret** key
   (starts `sb_secret_`). Do not paste it into chat, email or GitHub.
2. Vercel → project `coley-gaming` → **Settings → Environment Variables** →
   **Add**:
   - Key: `SUPABASE_SECRET_KEY`
   - Value: the secret key
   - Environments: Production and Preview
   - Tick **Sensitive**
3. Vercel → **Deployments** → newest production deployment → **⋯ → Redeploy**.

Only the room server (`/api/room`) uses this key. It is never sent to a browser.

## 3. Allow guest sign-in (Supabase)

Supabase → **Authentication → Sign In / Providers** → turn on
**Allow anonymous sign-ins** → **Save**.

Players join without an email address. Each browser gets a private guest ID,
and the database uses it to show each player only their own seat.

## Check it works

Open https://coley-gaming.vercel.app on two phones. On the first: pick a
game → **Create room**. On the second: **Join a room with a code** (or open
the shared link).

Sketch It stays one-screen only. Online play covers the other six games.

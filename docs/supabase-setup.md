# Connecting Supabase (online rooms)

Free tier is enough. Takes about 5 minutes.

1. Go to https://supabase.com and sign in (or create a free account).
2. Click **New project**. Name it `game-night`. Choose the region closest to
   your family. Set a database password and save it somewhere private (you
   will not need to share it).
3. Wait for the project to finish setting up (about 2 minutes).
4. Open **Project Settings → API** (may be labelled **API Keys**).
5. Copy two values and send them to Claude:
   - **Project URL** (looks like `https://abcdxyz.supabase.co`)
   - **Publishable key** (or **anon public** key)
6. **Do not send** the `service_role` / secret key, the database password, or
   anything marked secret. They are never needed in chat.

Claude then writes the database tables and security rules (Row Level Security
on every table) as a single SQL file, and gives you one paste-and-run step in
the Supabase **SQL Editor**.

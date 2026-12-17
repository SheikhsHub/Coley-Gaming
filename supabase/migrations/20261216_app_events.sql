-- Lightweight anonymous product telemetry for All Here.
-- Captures game popularity, daily completions, and room creation without PII.

create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  user_id uuid,
  event text not null check (char_length(event) between 1 and 40),
  props jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_app_events_event_created
  on public.app_events (event, created_at desc);

alter table public.app_events enable row level security;
-- Server-only writes via /api/room (service key); no public browser read access.

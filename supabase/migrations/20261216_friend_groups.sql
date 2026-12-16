-- Persistent Friend Groups ("Tables") for daily habit leaderboards & streaks.
-- Ready for Supabase Realtime sync across devices.

create table if not exists public.friend_groups (
  code text primary key check (char_length(code) between 4 and 6),
  name text not null check (char_length(name) between 1 and 28),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.friend_group_members (
  group_code text not null references public.friend_groups(code) on delete cascade,
  member_id text not null,
  display_name text not null check (char_length(display_name) between 1 and 16),
  completed_today text[] not null default '{}',
  streak integer not null default 0 check (streak >= 0),
  updated_day date not null default current_date,
  updated_at timestamptz not null default now(),
  primary key (group_code, member_id)
);

create index if not exists idx_friend_group_members_group_day
  on public.friend_group_members (group_code, updated_day desc);

alter table public.friend_groups enable row level security;
alter table public.friend_group_members enable row level security;

-- Public read by exact code (group code acts as invite capability); writes scoped via RPC/API.
create policy "friend_groups_select" on public.friend_groups
  for select using (true);

create policy "friend_group_members_select" on public.friend_group_members
  for select using (true);

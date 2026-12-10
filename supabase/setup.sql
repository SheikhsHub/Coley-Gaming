-- Game Night: online rooms.
-- Paste into the Supabase SQL Editor and click Run. Safe to run again.
--
-- Security model
--   * Every table has Row Level Security on.
--   * Browsers can read only one table, room_views, and only the row for the
--     seat they hold. That row is the game with everyone else's secrets
--     removed (other hands, untriggered mines/traps, the deal seed).
--   * The full game lives in room_secrets, which no browser can read.
--   * Only the room server (Vercel function, using the secret key) writes,
--     through cg_save_room / cg_load_room, which browsers cannot call.

create table if not exists public.rooms (
  code        text primary key check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$'),
  host        uuid not null references auth.users (id) on delete cascade,
  game        text not null,
  config      jsonb not null,
  phase       text not null check (phase in ('lobby', 'playing', 'over')),
  version     integer not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.room_secrets (
  room_code   text primary key references public.rooms (code) on delete cascade,
  session     jsonb,
  lock        jsonb,
  resume_at   bigint not null,
  updated_at  bigint not null
);

create table if not exists public.room_members (
  room_code   text not null references public.rooms (code) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  seat        integer not null,
  name        text not null,
  primary key (room_code, user_id),
  unique (room_code, seat)
);

create table if not exists public.room_views (
  room_code   text not null references public.rooms (code) on delete cascade,
  seat        integer not null,
  version     integer not null,
  view        jsonb not null,
  primary key (room_code, seat)
);

alter table public.rooms        enable row level security;
alter table public.room_secrets enable row level security;
alter table public.room_members enable row level security;
alter table public.room_views   enable row level security;

-- Belt and braces on top of RLS: browsers get no table rights except reading views.
revoke all on public.rooms, public.room_secrets, public.room_members, public.room_views from anon, authenticated;
grant select on public.room_views to authenticated;

-- True if the signed-in user holds this seat. SECURITY DEFINER so the policy
-- can check room_members, which browsers cannot read directly.
create or replace function public.cg_holds_seat(p_code text, p_seat integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.room_members m
    where m.room_code = p_code and m.seat = p_seat and m.user_id = (select auth.uid())
  );
$$;
revoke all on function public.cg_holds_seat(text, integer) from public, anon;
grant execute on function public.cg_holds_seat(text, integer) to authenticated;

drop policy if exists "Players read their own seat's view" on public.room_views;
create policy "Players read their own seat's view"
  on public.room_views for select
  to authenticated
  using (public.cg_holds_seat(room_code, seat));

-- Server only: load a room as one JSON object.
create or replace function public.cg_load_room(p_code text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'code', r.code, 'host', r.host, 'config', r.config, 'phase', r.phase, 'version', r.version,
    'session', s.session, 'lock', s.lock, 'resumeAt', s.resume_at, 'updatedAt', s.updated_at,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('userId', m.user_id, 'seat', m.seat, 'name', m.name) order by m.seat)
      from public.room_members m where m.room_code = r.code
    ), '[]'::jsonb)
  )
  from public.rooms r
  left join public.room_secrets s on s.room_code = r.code
  where r.code = p_code;
$$;

-- Server only: save a room and every seat's view in one transaction.
-- p_expected null = create (false if the code is taken); otherwise false if
-- the stored version is not p_expected (someone else saved first).
create or replace function public.cg_save_room(p_room jsonb, p_expected integer, p_views jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_code text := p_room->>'code';
begin
  if p_expected is null then
    -- Tidy up rooms nobody has touched for three days.
    delete from public.rooms where updated_at < now() - interval '3 days';
    insert into public.rooms (code, host, game, config, phase, version)
    values (v_code, (p_room->>'host')::uuid, p_room->'config'->>'game', p_room->'config', p_room->>'phase', (p_room->>'version')::integer)
    on conflict (code) do nothing;
    if not found then
      return false;
    end if;
  else
    update public.rooms
       set config = p_room->'config', phase = p_room->>'phase', version = (p_room->>'version')::integer, updated_at = now()
     where code = v_code and version = p_expected;
    if not found then
      return false;
    end if;
  end if;

  insert into public.room_secrets (room_code, session, lock, resume_at, updated_at)
  values (v_code, p_room->'session', p_room->'lock', (p_room->>'resumeAt')::bigint, (p_room->>'updatedAt')::bigint)
  on conflict (room_code) do update
    set session = excluded.session, lock = excluded.lock, resume_at = excluded.resume_at, updated_at = excluded.updated_at;

  delete from public.room_members
   where room_code = v_code
     and user_id not in (select (m->>'userId')::uuid from jsonb_array_elements(p_room->'members') m);
  insert into public.room_members (room_code, user_id, seat, name)
  select v_code, (m->>'userId')::uuid, (m->>'seat')::integer, m->>'name'
    from jsonb_array_elements(p_room->'members') m
  on conflict (room_code, user_id) do update set seat = excluded.seat, name = excluded.name;

  insert into public.room_views (room_code, seat, version, view)
  select v_code, (v->>'seat')::integer, (p_room->>'version')::integer, v->'view'
    from jsonb_array_elements(p_views) v
  on conflict (room_code, seat) do update set version = excluded.version, view = excluded.view;

  return true;
end;
$$;

revoke all on function public.cg_load_room(text) from public, anon, authenticated;
revoke all on function public.cg_save_room(jsonb, integer, jsonb) from public, anon, authenticated;
grant execute on function public.cg_load_room(text) to service_role;
grant execute on function public.cg_save_room(jsonb, integer, jsonb) to service_role;
grant all on public.rooms, public.room_secrets, public.room_members, public.room_views to service_role;

-- Live updates: players' devices hear about changes to their own seat's view.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_views'
  ) then
    alter publication supabase_realtime add table public.room_views;
  end if;
end;
$$;

-- Secret Santa (client-only) schema + RLS
-- Run this in the Supabase SQL editor as the `postgres` user.

create extension if not exists pgcrypto;

-- Rooms
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-Z0-9]{6}$'),
  status text not null default 'lobby' check (status in ('lobby', 'scheduled', 'countdown', 'assigned')),
  host_user_id uuid not null,
  -- When set, this is the "present opens at" time. At/after this timestamp, assignments should be generated.
  scheduled_start_at timestamptz,
  countdown_ends_at timestamptz,
  assignments_locked boolean not null default false,
  created_at timestamptz not null default now()
);

-- If upgrading an existing schema:
alter table public.rooms add column if not exists scheduled_start_at timestamptz;

-- Performance: due-room lookups for scheduled assignment generation.
create index if not exists rooms_due_countdown_idx
  on public.rooms (countdown_ends_at)
  where status = 'countdown' and assignments_locked = false;

create index if not exists rooms_due_scheduled_idx
  on public.rooms (scheduled_start_at)
  where status = 'scheduled' and assignments_locked = false and scheduled_start_at is not null;

-- Room members (players)
create table if not exists public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null,
  display_name text not null,
  joined_at timestamptz not null default now(),
  constraint room_members_room_user_unique unique (room_id, user_id),
  constraint room_members_room_display_name_unique unique (room_id, display_name)
);

create index if not exists room_members_room_id_idx on public.room_members(room_id);

-- Assignments (one row per giver)
create table if not exists public.assignments (
  room_id uuid not null references public.rooms(id) on delete cascade,
  giver_user_id uuid not null,
  receiver_user_id uuid not null,
  receiver_name text not null,
  primary key (room_id, giver_user_id)
);

-- If upgrading an existing schema:
alter table public.room_members drop column if exists exclusions;
alter table public.assignments drop column if exists revealed_at;

-- Helper: membership check (avoids RLS recursion in policies).
create or replace function public.is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.room_members rm
    where rm.room_id = p_room_id
      and rm.user_id = auth.uid()
  );
$$;

-- Helper: join by 6-char code without needing rooms SELECT.
create or replace function public.join_room(room_code text, display_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.rooms%rowtype;
  v_name text;
  v_constraint text;
begin
  v_name := nullif(btrim(display_name), '');
  if v_name is null then
    raise exception 'DISPLAY_NAME_REQUIRED';
  end if;

  select *
    into v_room
    from public.rooms
   where code = upper(room_code)
   limit 1;

  if v_room.id is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if v_room.status <> 'lobby' then
    raise exception 'ROOM_NOT_LOBBY';
  end if;

  begin
    insert into public.room_members (room_id, user_id, display_name)
    values (v_room.id, auth.uid(), v_name);
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'room_members_room_user_unique' then
        -- Already joined on this device/user; treat as success.
        return v_room.id;
      end if;
      raise;
  end;

  return v_room.id;
end;
$$;

grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.join_room(text, text) to authenticated;

-- RLS
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.assignments enable row level security;

-- rooms
drop policy if exists rooms_select_members on public.rooms;
create policy rooms_select_members
on public.rooms
for select
to authenticated
using (public.is_room_member(id));

drop policy if exists rooms_insert_self_host on public.rooms;
create policy rooms_insert_self_host
on public.rooms
for insert
to authenticated
with check (host_user_id = auth.uid());

drop policy if exists rooms_update_host on public.rooms;
create policy rooms_update_host
on public.rooms
for update
to authenticated
using (host_user_id = auth.uid())
with check (host_user_id = auth.uid());

-- room_members
drop policy if exists room_members_select_same_room on public.room_members;
create policy room_members_select_same_room
on public.room_members
for select
to authenticated
using (public.is_room_member(room_id));

drop policy if exists room_members_insert_self on public.room_members;
create policy room_members_insert_self
on public.room_members
for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists room_members_update_self_lobby on public.room_members;
create policy room_members_update_self_lobby
on public.room_members
for update
to authenticated
using (
  user_id = auth.uid()
  and (select r.status from public.rooms r where r.id = room_id) = 'lobby'
)
with check (
  user_id = auth.uid()
  and (select r.status from public.rooms r where r.id = room_id) = 'lobby'
);

-- Optional: host can remove members.
drop policy if exists room_members_delete_host on public.room_members;
create policy room_members_delete_host
on public.room_members
for delete
to authenticated
using (exists (
  select 1 from public.rooms r where r.id = room_id and r.host_user_id = auth.uid()
));

-- assignments
drop policy if exists assignments_select_self on public.assignments;
create policy assignments_select_self
on public.assignments
for select
to authenticated
using (giver_user_id = auth.uid());

drop policy if exists assignments_insert_host on public.assignments;
create policy assignments_insert_host
on public.assignments
for insert
to authenticated
with check (exists (
  select 1 from public.rooms r where r.id = room_id and r.host_user_id = auth.uid()
));

-- Optional: host can clear assignments during reset.
drop policy if exists assignments_delete_host on public.assignments;
create policy assignments_delete_host
on public.assignments
for delete
to authenticated
using (exists (
  select 1 from public.rooms r where r.id = room_id and r.host_user_id = auth.uid()
));

-- Column-level privileges: no updates allowed (assignments are server-generated).
revoke update on public.assignments from authenticated;

-- Grants (RLS still applies)
grant select, insert, update, delete on public.rooms to authenticated;
grant select, insert, update, delete on public.room_members to authenticated;
grant select, insert, delete on public.assignments to authenticated;

-- Realtime (setup note):
-- In Supabase Dashboard -> Database -> Replication:
-- 1) Enable replication.
-- 2) Add these tables to the `supabase_realtime` publication:
--    public.rooms, public.room_members, public.assignments

-- Run this script in Supabase SQL Editor.

do $$
begin
  create type user_role as enum (
    'admin',
    'cleaner',
    'security',
    'school_admin'
  );
exception
  when duplicate_object then null;
end
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null unique,
  role user_role not null default 'cleaner',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  nickname_value text;
  role_value user_role;
begin
  nickname_value := coalesce(
    nullif(trim(new.raw_user_meta_data->>'nickname'), ''),
    split_part(new.email, '@', 1)
  );

  begin
    role_value := coalesce(
      (new.raw_user_meta_data->>'role')::user_role,
      'cleaner'
    );
  exception when invalid_text_representation then
    role_value := 'cleaner';
  end;

  insert into public.profiles(id, nickname, role)
  values (new.id, nickname_value, role_value)
  on conflict (id) do update set
    nickname = excluded.nickname,
    role = excluded.role;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create table if not exists public.sensors (
  id uuid primary key default gen_random_uuid(),
  device_id text not null unique,
  name text not null,
  location text not null,
  is_wet boolean not null default false,
  battery integer not null default 100 check (battery between 0 and 100),
  user_id uuid not null references public.profiles(id) on delete cascade,
  note text not null default '',
  responsible text not null default '',
  alarm_acknowledged boolean not null default false,
  cleaned_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.sensors add column if not exists user_id uuid references public.profiles(id) on delete cascade;
alter table public.sensors add column if not exists location text;
alter table public.sensors add column if not exists is_wet boolean not null default false;
alter table public.sensors add column if not exists battery integer not null default 100;
alter table public.sensors add column if not exists note text not null default '';
alter table public.sensors add column if not exists responsible text not null default '';
alter table public.sensors add column if not exists alarm_acknowledged boolean not null default false;
alter table public.sensors add column if not exists cleaned_at timestamptz;
alter table public.sensors add column if not exists updated_at timestamptz not null default now();

alter table public.sensors enable row level security;

create or replace function public.is_privileged()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('admin', 'security', 'school_admin')
  );
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

drop policy if exists "profiles_read_self_or_privileged" on public.profiles;
create policy "profiles_read_self_or_privileged"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_privileged());

drop policy if exists "profiles_admin_update_roles" on public.profiles;
create policy "profiles_admin_update_roles"
  on public.profiles for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "sensors_select" on public.sensors;
create policy "sensors_select"
  on public.sensors for select
  to authenticated
  using (user_id = auth.uid() or public.is_privileged());

drop policy if exists "sensors_insert" on public.sensors;
create policy "sensors_insert"
  on public.sensors for insert
  to authenticated
  with check (
    user_id = auth.uid()
    or public.is_admin()
  );

drop policy if exists "sensors_update" on public.sensors;
create policy "sensors_update"
  on public.sensors for update
  to authenticated
  using (
    user_id = auth.uid()
    or public.is_privileged()
  )
  with check (
    user_id = auth.uid()
    or public.is_admin()
    or public.is_privileged()
  );

drop policy if exists "sensors_admin_delete" on public.sensors;
create policy "sensors_admin_delete"
  on public.sensors for delete
  to authenticated
  using (public.is_admin());

-- Realtime:
-- In Supabase Dashboard, Database > Replication, enable "sensors".

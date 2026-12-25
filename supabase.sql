-- Run once in Supabase → SQL Editor (safe to run again).
-- Also turn on: Authentication → Sign In / Providers → "Allow anonymous sign-ins".
--
-- How access works: each phone signs in anonymously (no account, nothing to type).
-- A phone can only read or change a circle after joining it with the circle's code,
-- so the public anon key in config.js can't be used to read anyone's data.

-- everything in a circle: members, plans, wishes, availability, photos…
create table if not exists items (
  id         text primary key,
  grp        text not null,
  kind       text not null,
  data       jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
create index if not exists items_grp on items (grp);

-- which phones (anonymous users) have joined which circle
create table if not exists joins (
  grp       text not null,
  uid       uuid not null default auth.uid(),
  joined_at timestamptz not null default now(),
  primary key (grp, uid)
);

create or replace function is_member(g text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from joins where grp = g and uid = auth.uid())
$$;

-- The only way to join: you must know the code, and (unless creating) the circle must exist.
-- shortcut: no rate limit on guessing codes (36^6 ≈ 2 billion); add one if Circle is ever shared publicly.
create or replace function join_circle(code text, make boolean default false) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or code !~ '^[A-Z0-9]{6}$' then return false; end if;
  if not make and not exists (select 1 from items where grp = code) then return false; end if;
  insert into joins (grp, uid) values (code, auth.uid()) on conflict do nothing;
  return true;
end $$;
revoke all on function join_circle(text, boolean) from public, anon;
grant execute on function join_circle(text, boolean) to authenticated;
revoke all on function is_member(text) from public, anon;
grant execute on function is_member(text) to authenticated;

-- the Data API only sees tables it's granted; rules below still decide which rows
grant select, insert, update on items to authenticated;
grant select, delete on joins to authenticated;

alter table items enable row level security;
alter table joins enable row level security;

drop policy if exists "open access" on items;
drop policy if exists "members read" on items;
drop policy if exists "members add" on items;
drop policy if exists "members change" on items;
create policy "members read"   on items for select to authenticated using (is_member(grp));
create policy "members add"    on items for insert to authenticated with check (is_member(grp));
create policy "members change" on items for update to authenticated using (is_member(grp)) with check (is_member(grp));
-- no delete policy: the app soft-deletes (kind = 'deleted') so friends' phones hear about it

drop policy if exists "own joins" on joins;
drop policy if exists "leave circle" on joins;
create policy "own joins"    on joins for select to authenticated using (uid = auth.uid());
create policy "leave circle" on joins for delete to authenticated using (uid = auth.uid());

do $$ begin
  alter publication supabase_realtime add table items;
exception when duplicate_object then null; end $$;

-- Shared photo albums. Files live under <circle code>/<random id>.jpg.
-- The bucket is public so photos load by link (links are random and only shown to members);
-- only members of a circle can upload or delete in its folder, and nobody can list files.
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do nothing;
drop policy if exists "photos read" on storage.objects;
drop policy if exists "photos upload" on storage.objects;
drop policy if exists "photos delete" on storage.objects;
create policy "photos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and is_member((storage.foldername(name))[1]));
create policy "photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and is_member((storage.foldername(name))[1]));

-- Run once in Supabase → SQL Editor (safe to run again).
-- Also turn on: Authentication → Sign In / Providers → "Allow anonymous sign-ins".
--
-- How access works: each phone signs in anonymously (no account, nothing to type).
-- A phone can only read or change a circle after joining it with the circle's invite code,
-- so the public key in config.js can't be used to read anyone's data.
-- Each profile belongs to the phones that made or reclaimed it; a profile code is needed to
-- take it over on a new phone. The person who made the circle can remove people and change the code.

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

-- each circle's current invite code (can change) and who made it
create table if not exists circles (
  grp   text primary key,
  code  text not null unique,
  owner uuid not null
);
-- circles made before this table existed: code stays the same, owner = whoever joined first
insert into circles (grp, code, owner)
  select distinct on (grp) grp, grp, uid from joins order by grp, joined_at
  on conflict do nothing;

-- which phone is which person (one person can have several phones)
create table if not exists seats (
  grp    text not null,
  uid    uuid not null,
  member text not null,
  primary key (grp, uid)
);
-- each person's profile code, shown only to them; needed to get their profile on a new phone
create table if not exists profile_codes (
  grp    text not null,
  member text not null,
  code   text not null,
  primary key (grp, member)
);
-- phones the owner removed; they can't rejoin with the code
create table if not exists removed (
  grp text not null,
  uid uuid not null,
  primary key (grp, uid)
);

create or replace function is_member(g text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from joins where grp = g and uid = auth.uid())
$$;
-- the person who made the circle, on any of their phones (their profile, reclaimed elsewhere, counts too)
create or replace function is_owner(g text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circles c where c.grp = g and (c.owner = auth.uid() or exists (
    select 1 from seats o join seats s on s.grp = o.grp and s.member = o.member
    where o.grp = g and o.uid = c.owner and s.uid = auth.uid())))
$$;
create or replace function my_member(g text) returns text
language sql stable security definer set search_path = public as $$
  select member from seats where grp = g and uid = auth.uid()
$$;
create or replace function rand_code(n int) returns text
language sql volatile set search_path = public as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(extensions.gen_random_bytes(1), 0) % 32, 1), '')
  from generate_series(1, n)
$$;

-- The only way in: a current invite code (or a circle this phone is already in).
-- Returns the circle's id, or null if there's no such circle or this phone was removed.
-- shortcut: no rate limit on guessing codes (32^6 ≈ 1 billion); add one if Circle is ever shared publicly.
drop function if exists join_circle(text, boolean);
create function join_circle(code text, make boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare g text;
begin
  if auth.uid() is null or join_circle.code !~ '^[A-Z0-9]{6}$' then return null; end if;
  if make then
    if exists (select 1 from circles c where c.grp = join_circle.code or c.code = join_circle.code)
       or exists (select 1 from items i where i.grp = join_circle.code) then return null; end if;
    insert into circles (grp, code, owner) values (join_circle.code, join_circle.code, auth.uid());
    g := join_circle.code;
  else
    select j.grp into g from joins j where j.grp = join_circle.code and j.uid = auth.uid();
    if g is null then select c.grp into g from circles c where c.code = join_circle.code; end if;
    if g is null or exists (select 1 from removed r where r.grp = g and r.uid = auth.uid()) then return null; end if;
  end if;
  insert into joins (grp, uid) values (g, auth.uid()) on conflict do nothing;
  return g;
end $$;

-- take over your profile on a new phone (or in the Home Screen app) with your profile code
-- shortcut: no rate limit on guessing (32^8 ≈ 1 trillion codes, and only circle members can try)
create or replace function claim_profile(g text, member_id text, profile_code text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(g) or not exists (
    select 1 from profile_codes p where p.grp = g and p.member = member_id and p.code = upper(trim(profile_code))
  ) then return false; end if;
  insert into seats (grp, uid, member) values (g, auth.uid(), member_id)
    on conflict (grp, uid) do update set member = excluded.member;
  return true;
end $$;

-- owner only: take someone out of the circle on all their phones
create or replace function remove_member(g text, member_id text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner(g) or exists (select 1 from seats where grp = g and member = member_id and uid = auth.uid()) then return false; end if;
  insert into removed (grp, uid) select grp, uid from seats where grp = g and member = member_id on conflict do nothing;
  delete from joins j using seats s where s.grp = g and s.member = member_id and j.grp = g and j.uid = s.uid;
  delete from seats where grp = g and member = member_id;
  delete from profile_codes where grp = g and member = member_id;
  update items set kind = 'deleted', data = '{}', updated_at = now() where grp = g and id = member_id;
  return true;
end $$;

-- owner only: new invite code; the old code and links stop working, nobody inside is removed
create or replace function change_code(g text) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_owner(g) then return null; end if;
  loop
    c := rand_code(6);
    exit when not exists (select 1 from circles where code = c or grp = c);
  end loop;
  update circles set code = c where grp = g;
  return c;
end $$;

-- a profile can only be changed by its own phones (the owner may only remove it);
-- the first phone to save a new profile owns it and gets its profile code
create or replace function guard_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare mine text;
begin
  if new.kind <> 'member' and (tg_op = 'INSERT' or old.kind <> 'member') then return new; end if;
  select member into mine from seats where grp = new.grp and uid = auth.uid();
  if mine = new.id then return new; end if;
  if tg_op = 'UPDATE' and new.kind = 'deleted' and is_owner(new.grp) then return new; end if;
  if mine is null and new.kind = 'member' and not exists (select 1 from seats where grp = new.grp and member = new.id) then
    insert into seats (grp, uid, member) values (new.grp, auth.uid(), new.id);
    insert into profile_codes (grp, member, code) values (new.grp, new.id, rand_code(8)) on conflict do nothing;
    return new;
  end if;
  raise exception 'that profile belongs to someone else' using errcode = '42501';
end $$;
drop trigger if exists guard_member on items;
create trigger guard_member before insert or update on items for each row execute function guard_member();

revoke all on function rand_code(int), guard_member() from public, anon, authenticated;
revoke all on function is_member(text), is_owner(text), my_member(text), join_circle(text, boolean), claim_profile(text, text, text),
  remove_member(text, text), change_code(text) from public, anon;
grant execute on function is_member(text), is_owner(text), my_member(text), join_circle(text, boolean), claim_profile(text, text, text),
  remove_member(text, text), change_code(text) to authenticated;

-- the Data API only sees what it's granted; the rules below still decide which rows
grant select, insert, update on items to authenticated;
grant select, delete on joins to authenticated;
grant select on circles, profile_codes to authenticated;
revoke all on seats, removed from anon, authenticated;

alter table items enable row level security;
alter table joins enable row level security;
alter table circles enable row level security;
alter table seats enable row level security;
alter table profile_codes enable row level security;
alter table removed enable row level security;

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

drop policy if exists "members see code" on circles;
create policy "members see code" on circles for select to authenticated using (is_member(grp));
drop policy if exists "own profile code" on profile_codes;
create policy "own profile code" on profile_codes for select to authenticated
  using (member = my_member(grp));

do $$ begin
  alter publication supabase_realtime add table items;
exception when duplicate_object then null; end $$;

-- Shared photo albums. Files live under <circle id>/<random id>.jpg.
-- The bucket is public so photos load by link (links are random and only shown to members);
-- only members of a circle can upload or see the file list in its folder; people can delete photos they added.
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do nothing;
drop policy if exists "photos read" on storage.objects;
drop policy if exists "photos upload" on storage.objects;
drop policy if exists "photos delete" on storage.objects;
drop policy if exists "photos list" on storage.objects;
create policy "photos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and is_member((storage.foldername(name))[1]));
create policy "photos list" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and is_member((storage.foldername(name))[1]));
-- the phone that uploaded it, or any phone of the person who added it (photo id = file name)
create policy "photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and is_member((storage.foldername(name))[1]) and (owner_id = auth.uid()::text or exists (
    select 1 from public.items i where i.grp = (storage.foldername(name))[1] and i.id = split_part(storage.filename(name), '.', 1)
      and i.kind = 'photo' and i.data->>'by' = public.my_member(i.grp))));

-- a free scheduled job (.github/workflows/keepalive.yml) calls this every few days so the free project isn't paused
create or replace function ping() returns boolean language sql stable as $$ select true $$;
grant execute on function ping() to anon, authenticated;

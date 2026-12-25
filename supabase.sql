-- Run once in Supabase → SQL Editor.
create table if not exists items (
  id         text primary key,
  grp        text not null,
  kind       text not null,
  data       jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
create index if not exists items_grp on items (grp);

alter table items enable row level security;
-- shortcut: no accounts, so anyone holding the public anon key can read/write any circle.
-- Fine for a private friend group; add Supabase Auth + per-group policies before sharing widely.
create policy "open access" on items for all using (true) with check (true);

alter publication supabase_realtime add table items;

-- Shared photo albums: a public bucket the app uploads hangout photos into.
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do nothing;
-- shortcut: same open access as the items table; scope by circle once there are accounts.
create policy "photos read" on storage.objects for select using (bucket_id = 'photos');
create policy "photos upload" on storage.objects for insert with check (bucket_id = 'photos');
create policy "photos delete" on storage.objects for delete using (bucket_id = 'photos');

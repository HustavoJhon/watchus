-- «Dónde ver»: pages where the household watches movies and series.
--
-- The list belongs to the household, not to a person: either member adds,
-- edits or removes a page and both see the same list. Plain CRUD under RLS; no
-- RPC is needed because a row never affects another one.

create table public.watch_sites (
  id uuid primary key default gen_random_uuid(),
  -- Filled in by the database; clients have no grant to send it.
  household_id uuid not null default private.my_household_id()
    references public.households (id) on delete cascade,
  name text not null,
  url text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint watch_sites_name_length check (
    length(btrim(name)) > 0 and length(name) <= 60
  ),
  -- The url ends up in an href the partner clicks: web addresses only, never
  -- `javascript:` or `data:`, whatever the client sends.
  constraint watch_sites_url_web check (
    url ~ '^https?://[^[:space:]]+$' and length(url) <= 2000
  ),
  constraint watch_sites_household_url_key unique (household_id, url)
);

comment on table public.watch_sites is
  'Pages where a household watches titles. Shared by both members.';

create trigger watch_sites_set_updated_at
  before update on public.watch_sites
  for each row execute procedure public.set_updated_at();

alter table public.watch_sites enable row level security;

revoke all on table public.watch_sites from anon, authenticated;
grant select, delete on table public.watch_sites to authenticated;
grant insert (name, url), update (name, url)
  on table public.watch_sites to authenticated;

create policy "watch_sites_select_household"
  on public.watch_sites for select
  to authenticated
  using (household_id = (select private.my_household_id()));

create policy "watch_sites_insert_household"
  on public.watch_sites for insert
  to authenticated
  with check (household_id = (select private.my_household_id()));

create policy "watch_sites_update_household"
  on public.watch_sites for update
  to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));

create policy "watch_sites_delete_household"
  on public.watch_sites for delete
  to authenticated
  using (household_id = (select private.my_household_id()));

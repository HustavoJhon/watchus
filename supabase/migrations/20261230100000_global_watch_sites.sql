-- «Dónde ver» becomes global: a page added by anyone is visible to every
-- signed-in user, with or without a household.
--
-- Reading is open; writing is not. Only whoever added a page, or their
-- household partner (as until now), can edit or remove it, so nobody can
-- repoint or delete a stranger's link.
--
-- Existing pages become global too. The same address saved by several
-- households is kept once (the oldest).

-- Filled in by the database; clients have no grant to send it. The page
-- outlives its author's account, without an owner.
alter table public.watch_sites
  add column created_by uuid default auth.uid()
    references public.profiles (id) on delete set null;

-- The author was not recorded: use the household's first member. The partner
-- keeps being able to manage it through the policies below.
update public.watch_sites s
set created_by = (
  select p.id
  from public.profiles p
  where p.household_id = s.household_id
  order by p.created_at, p.id
  limit 1
);

delete from public.watch_sites s
using public.watch_sites older
where older.url = s.url
  and (older.created_at, older.id) < (s.created_at, s.id);

drop policy "watch_sites_select_household" on public.watch_sites;
drop policy "watch_sites_insert_household" on public.watch_sites;
drop policy "watch_sites_update_household" on public.watch_sites;
drop policy "watch_sites_delete_household" on public.watch_sites;

-- Also drops the per-household unique constraint.
alter table public.watch_sites drop column household_id;
alter table public.watch_sites
  add constraint watch_sites_url_key unique (url);

create index watch_sites_created_by_idx on public.watch_sites (created_by);

comment on table public.watch_sites is
  'Pages to watch titles on. Global: everyone reads them; the author and their household partner manage them.';

create policy "watch_sites_select_all"
  on public.watch_sites for select
  to authenticated
  using (true);

create policy "watch_sites_insert_own"
  on public.watch_sites for insert
  to authenticated
  with check (created_by = (select auth.uid()));

create policy "watch_sites_update_own_or_partner"
  on public.watch_sites for update
  to authenticated
  using (
    created_by = (select auth.uid())
    or created_by in (select private.my_watch_partners())
  )
  with check (
    created_by = (select auth.uid())
    or created_by in (select private.my_watch_partners())
  );

create policy "watch_sites_delete_own_or_partner"
  on public.watch_sites for delete
  to authenticated
  using (
    created_by = (select auth.uid())
    or created_by in (select private.my_watch_partners())
  );

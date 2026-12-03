-- Fase 14: per-user episode progress (episode_progress, set_episodes_watched).
-- Runs as postgres. Simulates roles via SET LOCAL (JWT claims).
-- Scenario: A and B share a household, C lives in another one.
-- Verifies:
--   * marking an episode moves pending to watching, without moving the title;
--   * unmarking the last one goes back to pending; whole seasons in one call;
--   * finishing the series in the same call («marcar toda la serie»);
--   * each member's progress is independent, also between Hogar and Para mí;
--   * nobody can write episode rows directly or touch someone else's;
--   * the partner reads Hogar progress but never Para mí progress; C nothing;
--   * re-watching a finished title starts from zero; removing cascades;
--   * movies, bad input and lists the caller is not in are refused.

\pset format unaligned

-- ============================================================
-- SETUP (postgres, bypass RLS)
-- ============================================================
BEGIN;
truncate table public.episode_progress cascade;
truncate table public.watch_progress cascade;
truncate table public.reviews cascade;
truncate table public.personal_watchlist_order cascade;
truncate table public.household_watchlist_order cascade;
truncate table public.user_title_state cascade;
truncate table public.titles cascade;
truncate table public.households cascade;
truncate table public.profiles cascade;
truncate table auth.users cascade;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'a@example.com', '{"display_name":"A"}'::jsonb),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'b@example.com', '{"display_name":"B"}'::jsonb),
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3', 'c@example.com', '{"display_name":"C"}'::jsonb);

insert into public.households (id, name) values
  ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'Hogar de A y B'),
  ('cccccccc-2222-4222-8222-cccccccccccc', 'Hogar de C');

update public.profiles set household_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
  where id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2');
update public.profiles set household_id = 'cccccccc-2222-4222-8222-cccccccccccc'
  where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';

insert into public.titles (id, tmdb_id, media_type, title, year) values
  ('11111111-1111-4111-8111-111111111111', 1, 'movie', 'Interstellar', 2014),
  ('22222222-2222-4222-8222-222222222222', 2, 'tv', 'Dark', 2017),
  ('33333333-3333-4333-8333-333333333333', 3, 'movie', 'Dune', 2021),
  ('44444444-4444-4444-8444-444444444444', 4, 'tv', 'Mr. Robot', 2015),
  ('55555555-5555-4555-8555-555555555555', 5, 'movie', 'Whiplash', 2014);

create or replace function pg_temp.sqlstate_of(p_sql text)
returns text
language plpgsql
as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;

create or replace function pg_temp.hogar()
returns text
language sql
as $$
  select coalesce(string_agg(t.title || '#' || w.position, ',' order by w.position), '')
  from public.household_watchlist_order w
  join public.titles t on t.id = w.title_id
  where w.household_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
$$;

create or replace function pg_temp.para_mi(p_user uuid)
returns text
language sql
as $$
  select coalesce(string_agg(t.title || '#' || w.position, ',' order by w.position), '')
  from public.personal_watchlist_order w
  join public.titles t on t.id = w.title_id
  where w.user_id = p_user;
$$;
COMMIT;

create or replace function pg_temp.eps(p_user uuid, p_scope public.watch_scope)
returns text
language sql
as $$
  select coalesce(string_agg(season_number || 'x' || episode_number, ','
                  order by season_number, episode_number), '')
  from public.episode_progress
  where user_id = p_user
    and title_id = '22222222-2222-4222-8222-222222222222'
    and scope = p_scope;
$$;

create or replace function pg_temp.st(p_user uuid, p_scope public.watch_scope)
returns text
language sql
as $$
  select coalesce((select status::text from public.watch_progress
                   where user_id = p_user
                     and title_id = '22222222-2222-4222-8222-222222222222'
                     and scope = p_scope), 'none');
$$;
COMMIT;

-- ============================================================
-- E1-E4: marking moves pending to watching, in place
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select public.add_title_to_list('11111111-1111-4111-8111-111111111111', 'shared');
select public.add_title_to_list('22222222-2222-4222-8222-222222222222', 'shared');
select public.add_title_to_list('33333333-3333-4333-8333-333333333333', 'shared');
select public.add_title_to_list('22222222-2222-4222-8222-222222222222', 'personal');

select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'shared',
  '[{"id":101,"season":1,"episode":1}]', true);

select 'E1 first_episode_starts_watching' as tag,
       pg_temp.st('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') as got, 'watching' as expected;
select 'E2 title_keeps_its_position' as tag, pg_temp.hogar() as got,
       'Interstellar#1,Dark#2,Dune#3' as expected;
select 'E3 partner_untouched' as tag,
       pg_temp.st('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'shared') as got, 'watchlist' as expected;
select 'E4 para_mi_untouched' as tag,
       pg_temp.st('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'personal') || '/' ||
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'personal') as got,
       'watchlist/' as expected;
COMMIT;

-- ============================================================
-- E5-E8: whole season, idempotence, unmarking
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'shared',
  '[{"id":101,"season":1,"episode":1},{"id":102,"season":1,"episode":2},{"id":103,"season":1,"episode":3}]', true);
select 'E5 whole_season_marked_once' as tag,
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') as got, '1x1,1x2,1x3' as expected;

select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'shared',
  '[{"id":102,"season":1,"episode":2}]', false);
select 'E6 unmark_one' as tag,
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') || '/' ||
       pg_temp.st('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') as got,
       '1x1,1x3/watching' as expected;

select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'shared',
  '[{"id":101,"season":1,"episode":1},{"id":103,"season":1,"episode":3}]', false);
select 'E7 unmark_last_goes_back_to_pending' as tag,
       pg_temp.st('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') as got, 'watchlist' as expected;

-- TMDB renumbered: number 1x1 now has another id; the old row is replaced.
select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'shared',
  '[{"id":101,"season":1,"episode":1}]', true);
select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'shared',
  '[{"id":901,"season":1,"episode":1}]', true);
select 'E8 renumbered_episode_replaced' as tag, string_agg(tmdb_episode_id::text, ',') as got,
       '901' as expected
from public.episode_progress
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and scope = 'shared';
COMMIT;

-- ============================================================
-- E9-E12: independent progress between members and lists
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'shared',
  '[{"id":101,"season":1,"episode":1},{"id":102,"season":1,"episode":2}]', true);
select 'E9 b_has_own_progress' as tag,
       pg_temp.eps('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'shared') as got, '1x1,1x2' as expected;
select 'E10 a_progress_untouched' as tag,
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') as got, '1x1' as expected;

-- B «unmarks» the id A used (901): only B's own rows are looked at, and B has
-- none with that id, so nothing changes for anyone.
select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'shared',
  '[{"id":901,"season":1,"episode":1}]', false);
select 'E11 unmark_never_reaches_partner' as tag,
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') || '|' ||
       pg_temp.eps('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'shared') as got,
       '1x1|1x1,1x2' as expected;
COMMIT;

BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'personal',
  '[{"id":201,"season":2,"episode":1}]', true);
select 'E12 lists_track_separately' as tag,
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'personal') || '|' ||
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') as got,
       '2x1|1x1' as expected;
COMMIT;

-- ============================================================
-- E13-E17: privacy
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
select 'E13 partner_sees_hogar_progress' as tag, count(*)::int as got, 1 as expected
from public.episode_progress
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and scope = 'shared';
select 'E14 partner_never_sees_para_mi_progress' as tag, count(*)::int as got, 0 as expected
from public.episode_progress
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and scope = 'personal';
select 'E15 view_respects_rls' as tag, count(*)::int as got, 0 as expected
from public.episode_progress_seasons
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and scope = 'personal';
select 'E15b view_aggregates_by_season' as tag, array_to_string(episodes, ',') as got,
       '1,2' as expected
from public.episode_progress_seasons
where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2' and scope = 'shared' and season_number = 1;
select 'E16 no_direct_insert' as tag,
       pg_temp.sqlstate_of($q$insert into public.episode_progress
         (user_id, title_id, scope, tmdb_episode_id, season_number, episode_number)
         values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '22222222-2222-4222-8222-222222222222',
                 'shared', 555, 3, 3)$q$) as got,
       '42501' as expected;
select 'E16b no_direct_delete' as tag,
       pg_temp.sqlstate_of($q$delete from public.episode_progress$q$) as got,
       '42501' as expected;
COMMIT;

BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
select 'E17 other_household_sees_nothing' as tag, count(*)::int as got, 0 as expected
from public.episode_progress;
select 'E17b other_household_cannot_mark' as tag,
       pg_temp.sqlstate_of($q$select public.set_episodes_watched(
         '22222222-2222-4222-8222-222222222222', 'shared',
         '[{"id":101,"season":1,"episode":1}]', true)$q$) as got,
       '23514' as expected;
COMMIT;

BEGIN;
set local role anon;
select 'E17c anon_cannot_call' as tag,
       pg_temp.sqlstate_of($q$select public.set_episodes_watched(
         '22222222-2222-4222-8222-222222222222', 'shared',
         '[{"id":101,"season":1,"episode":1}]', true)$q$) as got,
       '42501' as expected;
select 'E17d anon_cannot_read' as tag,
       pg_temp.sqlstate_of($q$select 1 from public.episode_progress$q$) as got,
       '42501' as expected;
COMMIT;

-- ============================================================
-- E18-E21: bad input
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select 'E18 movies_have_no_episodes' as tag,
       pg_temp.sqlstate_of($q$select public.set_episodes_watched(
         '11111111-1111-4111-8111-111111111111', 'shared',
         '[{"id":1,"season":1,"episode":1}]', true)$q$) as got,
       '23514' as expected;
select 'E19 invalid_episode' as tag,
       pg_temp.sqlstate_of($q$select public.set_episodes_watched(
         '22222222-2222-4222-8222-222222222222', 'shared',
         '[{"id":-1,"season":1,"episode":1}]', true)$q$) as got,
       '23514' as expected;
select 'E19b empty_list' as tag,
       pg_temp.sqlstate_of($q$select public.set_episodes_watched(
         '22222222-2222-4222-8222-222222222222', 'shared', '[]', true)$q$) as got,
       '23514' as expected;
select 'E19c duplicated_numbers' as tag,
       pg_temp.sqlstate_of($q$select public.set_episodes_watched(
         '22222222-2222-4222-8222-222222222222', 'shared',
         '[{"id":7,"season":1,"episode":5},{"id":8,"season":1,"episode":5}]', true)$q$) as got,
       '23514' as expected;
select 'E20 not_in_this_list' as tag,
       pg_temp.sqlstate_of($q$select public.set_episodes_watched(
         '44444444-4444-4444-8444-444444444444', 'personal',
         '[{"id":1,"season":1,"episode":1}]', true)$q$) as got,
       '23514' as expected;
select 'E21 finish_only_when_marking' as tag,
       pg_temp.sqlstate_of($q$select public.set_episodes_watched(
         '22222222-2222-4222-8222-222222222222', 'shared',
         '[{"id":101,"season":1,"episode":1}]', false, true)$q$) as got,
       '23514' as expected;
select 'E21b failed_calls_changed_nothing' as tag,
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') as got, '1x1' as expected;
COMMIT;

-- ============================================================
-- E22-E26: finishing, watched stays watched, re-watch, removal
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'personal',
  '[{"id":201,"season":2,"episode":1},{"id":202,"season":2,"episode":2}]', true, true);
select 'E22 finish_marks_watched_and_leaves' as tag,
       pg_temp.st('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'personal') || '/' ||
       pg_temp.para_mi('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1') as got,
       'watched/' as expected;

select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'personal',
  '[{"id":202,"season":2,"episode":2}]', false);
select 'E23 unmarking_keeps_watched' as tag,
       pg_temp.st('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'personal') as got, 'watched' as expected;

select public.add_title_to_list('22222222-2222-4222-8222-222222222222', 'personal');
select 'E24 rewatch_starts_from_zero' as tag,
       pg_temp.st('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'personal') || '/' ||
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'personal') as got,
       'watchlist/' as expected;
select 'E24b rewatch_keeps_completion_date' as tag,
       (completed_at is not null)::text as got, 'true' as expected
from public.watch_progress
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '22222222-2222-4222-8222-222222222222' and scope = 'personal';
select 'E24c hogar_progress_kept' as tag,
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'shared') as got, '1x1' as expected;

select public.set_episodes_watched('22222222-2222-4222-8222-222222222222', 'personal',
  '[{"id":201,"season":2,"episode":1}]', true);
select public.remove_title_from_list('22222222-2222-4222-8222-222222222222', 'personal');
select 'E25 removal_cascades_progress' as tag,
       pg_temp.eps('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'personal') as got, '' as expected;
COMMIT;

-- Hogar: once the partner started (has episodes), A cannot wipe it by removing.
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select 'E26 hogar_removal_refused_after_partner_started' as tag,
       pg_temp.sqlstate_of($q$select public.remove_title_from_list(
         '22222222-2222-4222-8222-222222222222', 'shared')$q$) as got,
       '23514' as expected;
select 'E26b partner_progress_intact' as tag,
       pg_temp.eps('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'shared') as got, '1x1,1x2' as expected;
COMMIT;

-- ============================================================
-- E27: summary and Realtime
-- ============================================================
BEGIN;
select 'E27 summary_follows_hogar' as tag, watch_status::text as got, 'watching' as expected
from public.user_title_state
where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
  and title_id = '22222222-2222-4222-8222-222222222222';
select 'E27b not_in_realtime' as tag, count(*)::int as got, 0 as expected
from pg_publication_tables
where pubname = 'supabase_realtime' and tablename = 'episode_progress';
COMMIT;

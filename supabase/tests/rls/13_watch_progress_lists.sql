-- Fase 13: Hogar / Para mí with per-list participations (watch_progress).
-- Runs as postgres. Simulates roles via SET LOCAL (JWT claims).
-- Scenario: A and B share a household, C lives in another one.
-- Verifies:
--   * both lists are independent: a title can be in Hogar and Para mí at once,
--     with its own position and status in each, and no duplicated title row;
--   * new titles go to the end, positions stay dense 1..N and never shift;
--   * «Viendo» stays in the queue; «Visto» leaves Para mí at once and leaves
--     Hogar only when every member finished it; each member sees who did;
--   * re-adding a finished title appends it again and keeps its history;
--   * nobody can write participations directly, and an RPC only ever changes
--     the caller's own participation;
--   * the partner never reads Para mí (participations, queue or state rows);
--   * removing from a list, undoing a completion and completion dates.
--
-- Errors are asserted with pg_temp.sqlstate_of(), which returns the SQLSTATE as
-- an assertion row, so a missing rejection fails the suite instead of aborting
-- the transaction silently.

\pset format unaligned

-- ============================================================
-- SETUP (postgres, bypass RLS)
-- ============================================================
BEGIN;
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

-- ============================================================
-- L1-L4: adding appends at the end of each list, independently
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

select public.add_title_to_list('11111111-1111-4111-8111-111111111111', 'shared');
select public.add_title_to_list('22222222-2222-4222-8222-222222222222', 'shared');
select public.add_title_to_list('33333333-3333-4333-8333-333333333333', 'shared');

select 'L1 hogar_appends_in_order' as tag, pg_temp.hogar() as got,
       'Interstellar#1,Dark#2,Dune#3' as expected;

select 'L2 every_member_takes_part' as tag, count(*)::int as got, 6 as expected
from public.watch_progress where scope = 'shared' and status = 'watchlist';

-- The same title also goes to Para mí: separate list, separate numbering.
select public.add_title_to_list('44444444-4444-4444-8444-444444444444', 'personal');
select public.add_title_to_list('11111111-1111-4111-8111-111111111111', 'personal');

select 'L3 para_mi_numbers_independently' as tag,
       pg_temp.para_mi('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1') as got,
       'Mr. Robot#1,Interstellar#2' as expected;

select 'L4 adding_does_not_shift_hogar' as tag, pg_temp.hogar() as got,
       'Interstellar#1,Dark#2,Dune#3' as expected;

-- Adding again something already active changes nothing.
select public.add_title_to_list('22222222-2222-4222-8222-222222222222', 'shared');
select 'L4b re_adding_active_is_noop' as tag, pg_temp.hogar() as got,
       'Interstellar#1,Dark#2,Dune#3' as expected;

select 'L4c no_duplicated_titles' as tag, count(*)::int as got, 5 as expected
from public.titles;
COMMIT;

-- ============================================================
-- L5: watched in Para mí does not touch Hogar
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

select public.set_title_status('11111111-1111-4111-8111-111111111111', 'personal', 'watched');

select 'L5 watched_leaves_para_mi' as tag,
       pg_temp.para_mi('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1') as got,
       'Mr. Robot#1' as expected;

select 'L5b hogar_untouched' as tag, pg_temp.hogar() as got,
       'Interstellar#1,Dark#2,Dune#3' as expected;

select 'L5c own_hogar_participation_untouched' as tag, status::text as got,
       'watchlist' as expected
from public.watch_progress
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '11111111-1111-4111-8111-111111111111' and scope = 'shared';
COMMIT;

-- ============================================================
-- L6-L10: Viendo stays; Visto leaves Hogar only when both finished
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

select public.set_title_status('22222222-2222-4222-8222-222222222222', 'shared', 'watching');
select 'L6 watching_keeps_position' as tag, pg_temp.hogar() as got,
       'Interstellar#1,Dark#2,Dune#3' as expected;

update public.user_title_state set rating = 4.5
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '22222222-2222-4222-8222-222222222222';

select public.set_title_status('22222222-2222-4222-8222-222222222222', 'shared', 'watched');
select 'L7 stays_while_partner_pending' as tag, pg_temp.hogar() as got,
       'Interstellar#1,Dark#2,Dune#3' as expected;
COMMIT;

BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';

select 'L8 partner_sees_who_finished' as tag,
       string_agg(p.display_name || ':' || wp.status, ',' order by p.display_name) as got,
       'A:watched,B:watchlist' as expected
from public.watch_progress wp
join public.profiles p on p.id = wp.user_id
where wp.title_id = '22222222-2222-4222-8222-222222222222' and wp.scope = 'shared';

select 'L9 partner_cannot_read_para_mi' as tag, count(*)::int as got, 0 as expected
from public.watch_progress
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and scope = 'personal';

select 'L9b partner_cannot_read_para_mi_queue' as tag, count(*)::int as got, 0 as expected
from public.personal_watchlist_order
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

-- Mr. Robot is only in A's Para mí: not even A's state row is visible.
select 'L9c partner_cannot_read_private_state' as tag, count(*)::int as got, 0 as expected
from public.user_title_state
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '44444444-4444-4444-8444-444444444444';

select public.set_title_status('22222222-2222-4222-8222-222222222222', 'shared', 'watched');
select 'L10 leaves_when_both_finished' as tag, pg_temp.hogar() as got,
       'Interstellar#1,Dune#2' as expected;
COMMIT;

-- ============================================================
-- L11: re-adding a finished title starts a new viewing, keeps history
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

select public.add_title_to_list('22222222-2222-4222-8222-222222222222', 'shared');

select 'L11 readded_goes_last' as tag, pg_temp.hogar() as got,
       'Interstellar#1,Dune#2,Dark#3' as expected;

select 'L11b own_history_kept' as tag,
       (status = 'watchlist' and completed_at is not null)::text as got,
       'true' as expected
from public.watch_progress
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '22222222-2222-4222-8222-222222222222' and scope = 'shared';

select 'L11c rating_and_watched_date_kept' as tag,
       (rating = 4.5 and watch_status = 'watched' and watched_at is not null)::text as got,
       'true' as expected
from public.user_title_state
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '22222222-2222-4222-8222-222222222222';

select 'L11d partner_completion_not_reset' as tag, status::text as got,
       'watched' as expected
from public.watch_progress
where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
  and title_id = '22222222-2222-4222-8222-222222222222' and scope = 'shared';
COMMIT;

-- ============================================================
-- L12-L13: no direct writes; RPCs only touch the caller
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';

select 'L12 direct_insert_denied' as tag,
       pg_temp.sqlstate_of($q$
         insert into public.watch_progress (user_id, title_id, scope, status)
         values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
                 '55555555-5555-4555-8555-555555555555', 'shared', 'watchlist')
       $q$) as got,
       '42501' as expected;

select 'L12b direct_update_denied' as tag,
       pg_temp.sqlstate_of($q$
         update public.watch_progress set status = 'watched'
         where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
       $q$) as got,
       '42501' as expected;

select 'L12c direct_delete_denied' as tag,
       pg_temp.sqlstate_of($q$
         delete from public.watch_progress
         where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
       $q$) as got,
       '42501' as expected;

select public.set_title_status('33333333-3333-4333-8333-333333333333', 'shared', 'watching');

select 'L13 partner_rpc_leaves_mine_alone' as tag,
       string_agg(p.display_name || ':' || wp.status, ',' order by p.display_name) as got,
       'A:watchlist,B:watching' as expected
from public.watch_progress wp
join public.profiles p on p.id = wp.user_id
where wp.title_id = '33333333-3333-4333-8333-333333333333' and wp.scope = 'shared';
COMMIT;

-- ============================================================
-- L14-L15: removing from a list
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

select public.remove_title_from_list('44444444-4444-4444-8444-444444444444', 'personal');
select 'L14 removed_from_para_mi' as tag,
       pg_temp.para_mi('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1') as got,
       '' as expected;

select 'L14b removing_absent_rejected' as tag,
       pg_temp.sqlstate_of($q$
         select public.remove_title_from_list(
           '44444444-4444-4444-8444-444444444444', 'personal')
       $q$) as got,
       '23514' as expected;

-- B already started Dune: A cannot wipe B's progress by removing it.
select 'L15 cannot_remove_partner_in_progress' as tag,
       pg_temp.sqlstate_of($q$
         select public.remove_title_from_list(
           '33333333-3333-4333-8333-333333333333', 'shared')
       $q$) as got,
       '23514' as expected;

-- Interstellar: nobody started it, so it leaves Hogar for both.
select public.remove_title_from_list('11111111-1111-4111-8111-111111111111', 'shared');
select 'L15b removed_from_hogar' as tag, pg_temp.hogar() as got,
       'Dune#1,Dark#2' as expected;

-- A's finished participation in Para mí survives as history.
select 'L15c history_survives_removal' as tag, count(*)::int as got, 1 as expected
from public.watch_progress
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '11111111-1111-4111-8111-111111111111' and status = 'watched';
COMMIT;

-- ============================================================
-- L16-L18: undo and completion dates
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

select public.add_title_to_list('55555555-5555-4555-8555-555555555555', 'personal');
select public.set_title_status(
  '55555555-5555-4555-8555-555555555555', 'personal', 'watched', '2026-01-15'
);

select 'L16 completion_date_recorded' as tag, watched_at::text as got,
       '2026-01-15' as expected
from public.user_title_state
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '55555555-5555-4555-8555-555555555555';

select public.set_title_status(
  '55555555-5555-4555-8555-555555555555', 'personal', 'watchlist', null, true
);

select 'L17 undo_clears_completion' as tag,
       (completed_at is null and status = 'watchlist')::text as got,
       'true' as expected
from public.watch_progress
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '55555555-5555-4555-8555-555555555555' and scope = 'personal';

select 'L17b undo_returns_to_para_mi' as tag,
       pg_temp.para_mi('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1') as got,
       'Whiplash#1' as expected;

select 'L17c summary_follows_undo' as tag,
       coalesce(watch_status::text, 'null') || ':' || coalesce(watched_at::text, 'null') as got,
       'watchlist:null' as expected
from public.user_title_state
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '55555555-5555-4555-8555-555555555555';

select 'L18 future_date_rejected' as tag,
       pg_temp.sqlstate_of($q$
         select public.set_title_status(
           '55555555-5555-4555-8555-555555555555', 'personal', 'watched',
           current_date + 30)
       $q$) as got,
       '23514' as expected;

select 'L18b date_only_for_watched' as tag,
       pg_temp.sqlstate_of($q$
         select public.set_title_status(
           '55555555-5555-4555-8555-555555555555', 'personal', 'watching',
           current_date)
       $q$) as got,
       '23514' as expected;
COMMIT;

-- ============================================================
-- L19-L21: other households, anonymous callers
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';

select 'L19 other_household_reads_nothing' as tag, count(*)::int as got, 0 as expected
from public.watch_progress;

select public.add_title_to_list('33333333-3333-4333-8333-333333333333', 'shared');

select 'L19b other_household_queue_is_its_own' as tag, count(*)::int as got, 1 as expected
from public.household_watchlist_order;
COMMIT;

BEGIN;
select 'L20 hogar_unaffected_by_other_household' as tag, pg_temp.hogar() as got,
       'Dune#1,Dark#2' as expected;

select 'L20b one_title_row_for_both_households' as tag, count(*)::int as got, 1 as expected
from public.titles where tmdb_id = 3;
COMMIT;

BEGIN;
set local role anon;
select 'L21 anon_cannot_call_rpcs' as tag,
       pg_temp.sqlstate_of($q$
         select public.add_title_to_list(
           '55555555-5555-4555-8555-555555555555', 'personal')
       $q$) as got,
       '42501' as expected;

select 'L21b anon_cannot_read' as tag,
       pg_temp.sqlstate_of($q$ select count(*) from public.watch_progress $q$) as got,
       '42501' as expected;
COMMIT;

-- ============================================================
-- L22: Para mí becomes visible to the partner only as finished history
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select public.set_title_status('55555555-5555-4555-8555-555555555555', 'personal', 'watching');
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
select 'L22 watching_in_para_mi_is_private' as tag, count(*)::int as got, 0 as expected
from public.user_title_state
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '55555555-5555-4555-8555-555555555555';

set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select public.set_title_status('55555555-5555-4555-8555-555555555555', 'personal', 'watched');
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
select 'L22b finished_is_history' as tag, count(*)::int as got, 1 as expected
from public.user_title_state
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '55555555-5555-4555-8555-555555555555';
COMMIT;

-- ============================================================
-- L23: invariants after everything above
-- ============================================================
BEGIN;
select 'L23 queues_dense' as tag, count(*)::int as got, 0 as expected
from (
  select household_id::text as k, position,
         row_number() over (partition by household_id order by position) as rn
  from public.household_watchlist_order
  union all
  select user_id::text, position,
         row_number() over (partition by user_id order by position)
  from public.personal_watchlist_order
) q
where position <> rn;

select 'L23b queues_match_active_participations' as tag, count(*)::int as got, 0 as expected
from (
  select w.title_id from public.household_watchlist_order w
  where not exists (
    select 1 from public.watch_progress wp
    join public.profiles p on p.id = wp.user_id
    where p.household_id = w.household_id and wp.title_id = w.title_id
      and wp.scope = 'shared' and wp.status <> 'watched')
  union all
  select w.title_id from public.personal_watchlist_order w
  where not exists (
    select 1 from public.watch_progress wp
    where wp.user_id = w.user_id and wp.title_id = w.title_id
      and wp.scope = 'personal' and wp.status <> 'watched')
) broken;

select 'L23c new_tables_not_in_realtime' as tag, count(*)::int as got, 0 as expected
from pg_publication_tables
where pubname = 'supabase_realtime' and tablename = 'watch_progress';
COMMIT;

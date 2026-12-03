-- Queue priority and original-title regression tests.
-- Runs as postgres. Simulates roles via SET LOCAL (JWT claims).
-- Scenario: A and B share a household, C lives in another household.
-- Verifies:
--   * get_or_create_title stores original_title, stays idempotent (one row per
--     tmdb_id + media_type), only fills a still-empty original_title and keeps
--     accepting the legacy 8-argument call.
--   * adding titles appends them at the END of the chosen queue: the household
--     and personal queues number independently 1..N and an add never shifts
--     existing positions.
--   * the single-write «queue this title» upsert (status + scope together)
--     moves a title to the end of the other queue and compacts the source.
--   * finishing a title (watched) leaves its queue once every member finished
--     it, without losing the rating, and re-queueing it appends at the end with
--     the rating intact.
--   * reordering one queue never touches the other.
--   * the partner never sees the personal queue nor its order rows, and C's
--     household is unaffected.

\pset format unaligned

-- ============================================================
-- SETUP (postgres, bypass RLS)
-- ============================================================
BEGIN;
truncate table public.reviews cascade;
truncate table public.personal_watchlist_order cascade;
truncate table public.household_watchlist_order cascade;
truncate table public.user_title_state cascade;
truncate table public.titles cascade;
truncate table public.households cascade;
truncate table public.profiles cascade;
truncate table auth.users cascade;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'a@example.com',
    '{"display_name":"A"}'::jsonb),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'b@example.com',
    '{"display_name":"B"}'::jsonb),
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3', 'c@example.com',
    '{"display_name":"C"}'::jsonb);

insert into public.households (id, name) values
  ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'Hogar de A y B'),
  ('cccccccc-2222-4222-8222-cccccccccccc', 'Hogar de C');

update public.profiles set household_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
  where id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
               'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2');
update public.profiles set household_id = 'cccccccc-2222-4222-8222-cccccccccccc'
  where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';

insert into public.titles (id, tmdb_id, media_type, title, year) values
  ('11111111-1111-4111-8111-111111111111', 1, 'movie', 'Serie A', 2020),
  ('22222222-2222-4222-8222-222222222222', 2, 'movie', 'Película B', 2021),
  ('33333333-3333-4333-8333-333333333333', 3, 'tv', 'Serie C', 2022),
  ('44444444-4444-4444-8444-444444444444', 4, 'movie', 'Película D', 2023),
  ('55555555-5555-4555-8555-555555555555', 5, 'tv', 'Serie E', 2024),
  ('66666666-6666-4666-8666-666666666666', 6, 'movie', 'Película F', 2025);
COMMIT;

-- ============================================================
-- O: original title on get_or_create_title
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

select 'O1 stores_original_title' as tag,
       (original_title = 'La Casa de Papel' and title = 'Money Heist')::text as got,
       'true' as expected
from public.get_or_create_title(
  71446, 'tv'::public.media_type, 'Money Heist', 2017, '', null, null,
  '{}'::text[], 'La Casa de Papel'
);

select 'O2 idempotent_and_not_overwritten' as tag,
       (original_title = 'La Casa de Papel')::text as got,
       'true' as expected
from public.get_or_create_title(
  71446, 'tv'::public.media_type, 'Otro', 2017, '', null, null,
  '{}'::text[], 'Algo distinto'
);

select 'O3 single_row' as tag, count(*)::int as got, 1 as expected
from public.titles where tmdb_id = 71446 and media_type = 'tv';

-- Legacy call without the new argument still resolves (old clients).
select 'O4 legacy_8_arg_call' as tag,
       (id is not null and original_title is null)::text as got,
       'true' as expected
from public.get_or_create_title(
  129, 'movie'::public.media_type, 'El viaje de Chihiro', 2001, '', null, null,
  '{}'::text[]
);

-- A later add that knows the original title fills the empty column once.
select 'O5 fills_missing_original_title' as tag,
       (original_title = '千と千尋の神隠し' and title = 'El viaje de Chihiro')::text as got,
       'true' as expected
from public.get_or_create_title(
  129, 'movie'::public.media_type, 'Spirited Away', 2001, '', null, null,
  '{}'::text[], '千と千尋の神隠し'
);

-- Blank original titles are stored as unknown instead of failing.
select 'O6 blank_original_title_is_null' as tag,
       (original_title is null)::text as got,
       'true' as expected
from public.get_or_create_title(
  130, 'movie'::public.media_type, 'Sin original', 2001, '', null, null,
  '{}'::text[], '   '
);
COMMIT;

BEGIN;
select 'O7 anon_cannot_call' as tag,
       has_function_privilege(
         'anon',
         'public.get_or_create_title(integer, public.media_type, text, integer, text, text, text, text[], text)',
         'execute'
       )::text as got,
       'false' as expected;
COMMIT;

-- ============================================================
-- Q: titles are appended at the end of their own queue
-- ============================================================
-- A adds A, B, C to the household queue and E to «solo para mí».
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
insert into public.user_title_state (user_id, title_id, watch_status, rating) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'watchlist', 4.5);
insert into public.user_title_state (user_id, title_id, watch_status) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '22222222-2222-4222-8222-222222222222', 'watchlist');
insert into public.user_title_state (user_id, title_id, watch_status) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '33333333-3333-4333-8333-333333333333', 'watchlist');
insert into public.user_title_state (user_id, title_id, watch_status, watch_scope) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '55555555-5555-4555-8555-555555555555', 'watchlist', 'personal');
COMMIT;

-- B adds D to the household queue: it lands at #4, nothing else moves.
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
insert into public.user_title_state (user_id, title_id, watch_status) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '44444444-4444-4444-8444-444444444444', 'watchlist');

with q as (
  select string_agg(t.title, ',' order by w.position) s
  from public.household_watchlist_order w
  join public.titles t on t.id = w.title_id
)
select 'Q1 shared_queue_appends_in_order' as tag, s as got,
       'Serie A,Película B,Serie C,Película D' as expected from q;

with q as (
  select string_agg(w.position::text, ',' order by w.position) s
  from public.household_watchlist_order w
)
select 'Q2 shared_positions_gap_free' as tag, s as got, '1,2,3,4' as expected from q;

-- B cannot see A's personal queue at all.
select 'Q3 partner_sees_no_personal_rows' as tag, count(*)::int as got, 0 as expected
from public.personal_watchlist_order;
COMMIT;

-- A adds F to «solo para mí»: #2 there, the household queue is untouched.
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
insert into public.user_title_state (user_id, title_id, watch_status, watch_scope) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '66666666-6666-4666-8666-666666666666', 'watchlist', 'personal');

with q as (
  select string_agg(t.title || '#' || w.position, ',' order by w.position) s
  from public.personal_watchlist_order w
  join public.titles t on t.id = w.title_id
)
select 'Q4 personal_queue_numbers_independently' as tag, s as got,
       'Serie E#1,Película F#2' as expected from q;

select 'Q5 shared_queue_unchanged_by_personal_add' as tag, count(*)::int as got, 4 as expected
from public.household_watchlist_order;
COMMIT;

-- ============================================================
-- R: reordering one queue never touches the other
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
-- «Mover al principio» for Película D.
select public.reorder_household_watchlist(array[
  '44444444-4444-4444-8444-444444444444',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
]::uuid[]);

with q as (
  select string_agg(t.title, ',' order by w.position) s
  from public.household_watchlist_order w
  join public.titles t on t.id = w.title_id
)
select 'R1 move_to_top_persists' as tag, s as got,
       'Película D,Serie A,Película B,Serie C' as expected from q;

with q as (
  select string_agg(t.title || '#' || w.position, ',' order by w.position) s
  from public.personal_watchlist_order w
  join public.titles t on t.id = w.title_id
)
select 'R2 personal_queue_untouched' as tag, s as got,
       'Serie E#1,Película F#2' as expected from q;

-- «Mover al final» in the personal queue leaves the household one alone.
select public.reorder_personal_watchlist(array[
  '66666666-6666-4666-8666-666666666666',
  '55555555-5555-4555-8555-555555555555'
]::uuid[]);

with q as (
  select string_agg(t.title, ',' order by w.position) s
  from public.household_watchlist_order w
  join public.titles t on t.id = w.title_id
)
select 'R3 shared_queue_untouched' as tag, s as got,
       'Película D,Serie A,Película B,Serie C' as expected from q;

-- A stale list (missing a title) is rejected and nothing changes.
savepoint sp_stale;
select public.reorder_household_watchlist(array[
  '11111111-1111-4111-8111-111111111111',
  '44444444-4444-4444-8444-444444444444'
]::uuid[]);
rollback to savepoint sp_stale;

with q as (
  select string_agg(t.title, ',' order by w.position) s
  from public.household_watchlist_order w
  join public.titles t on t.id = w.title_id
)
select 'R4 stale_reorder_changes_nothing' as tag, s as got,
       'Película D,Serie A,Película B,Serie C' as expected from q;
COMMIT;

-- ============================================================
-- M: one-write «queue this title» moves between queues
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
-- Película B (household #3) -> solo para mí: end of personal, household compacts.
insert into public.user_title_state (user_id, title_id, watch_status, watch_scope)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '22222222-2222-4222-8222-222222222222', 'watchlist', 'personal')
on conflict (user_id, title_id) do update
  set watch_status = excluded.watch_status, watch_scope = excluded.watch_scope;

with q as (
  select string_agg(t.title || '#' || w.position, ',' order by w.position) s
  from public.household_watchlist_order w
  join public.titles t on t.id = w.title_id
)
select 'M1 source_queue_compacted' as tag, s as got,
       'Película D#1,Serie A#2,Serie C#3' as expected from q;

with q as (
  select string_agg(t.title || '#' || w.position, ',' order by w.position) s
  from public.personal_watchlist_order w
  join public.titles t on t.id = w.title_id
)
select 'M2 appended_to_target_end' as tag, s as got,
       'Película F#1,Serie E#2,Película B#3' as expected from q;

-- Queueing it again in the same queue is a no-op: it keeps #3.
insert into public.user_title_state (user_id, title_id, watch_status, watch_scope)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '22222222-2222-4222-8222-222222222222', 'watchlist', 'personal')
on conflict (user_id, title_id) do update
  set watch_status = excluded.watch_status, watch_scope = excluded.watch_scope;

select 'M3 requeue_same_queue_keeps_place' as tag, position as got, 3 as expected
from public.personal_watchlist_order
where title_id = '22222222-2222-4222-8222-222222222222';
COMMIT;

-- ============================================================
-- W: finishing a title keeps its history; re-queueing appends at the end
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
update public.user_title_state set watch_status = 'watched'
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '11111111-1111-4111-8111-111111111111';

-- Since Fase 13 B takes part in every Hogar title, so A finishing it is not
-- enough: it stays in the queue until B finishes it too.
select 'W1 watched_by_one_stays_in_queue' as tag, count(*)::int as got, 1 as expected
from public.household_watchlist_order
where title_id = '11111111-1111-4111-8111-111111111111';

set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
select public.set_title_status(
  '11111111-1111-4111-8111-111111111111', 'shared', 'watched'
);
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

select 'W1b watched_by_both_leaves_queue' as tag, count(*)::int as got, 0 as expected
from public.household_watchlist_order
where title_id = '11111111-1111-4111-8111-111111111111';

select 'W2 rating_and_watched_at_kept' as tag,
       (rating = 4.5 and watched_at is not null)::text as got,
       'true' as expected
from public.user_title_state
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '11111111-1111-4111-8111-111111111111';

insert into public.user_title_state (user_id, title_id, watch_status, watch_scope)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'watchlist', 'shared')
on conflict (user_id, title_id) do update
  set watch_status = excluded.watch_status, watch_scope = excluded.watch_scope;

with q as (
  select string_agg(t.title || '#' || w.position, ',' order by w.position) s
  from public.household_watchlist_order w
  join public.titles t on t.id = w.title_id
)
select 'W3 requeued_title_goes_last' as tag, s as got,
       'Película D#1,Serie C#2,Serie A#3' as expected from q;

select 'W4 rating_survives_requeue' as tag, rating::text as got, '4.5' as expected
from public.user_title_state
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and title_id = '11111111-1111-4111-8111-111111111111';
COMMIT;

-- ============================================================
-- I: isolation
-- ============================================================
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
-- The partner shares the household queue (and its numbering)...
with q as (
  select string_agg(w.position::text, ',' order by w.position) s
  from public.household_watchlist_order w
)
select 'I1 partner_sees_same_shared_numbers' as tag, s as got, '1,2,3' as expected from q;

-- ...but not A's personal pending states nor their order.
select 'I2 partner_cannot_see_personal_pending' as tag, count(*)::int as got, 0 as expected
from public.user_title_state
where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  and watch_status = 'watchlist' and watch_scope = 'personal';

-- and cannot reorder it either (the RPC works on the caller's own queue).
savepoint sp_foreign;
select public.reorder_personal_watchlist(array[
  '55555555-5555-4555-8555-555555555555'
]::uuid[]);
rollback to savepoint sp_foreign;

set local role postgres;
with q as (
  select string_agg(t.title || '#' || w.position, ',' order by w.position) s
  from public.personal_watchlist_order w
  join public.titles t on t.id = w.title_id
  where w.user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
)
select 'I3 personal_queue_unchanged_by_partner' as tag, s as got,
       'Película F#1,Serie E#2,Película B#3' as expected from q;
COMMIT;

BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
select 'I4 other_household_sees_no_queue' as tag, count(*)::int as got, 0 as expected
from public.household_watchlist_order;
COMMIT;

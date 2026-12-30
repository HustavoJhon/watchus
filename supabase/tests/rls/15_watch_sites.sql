-- RLS / «Dónde ver» (watch_sites) tests.
-- Runs as postgres. Simulates roles via SET LOCAL (JWT claims).
-- Scenario: A and B share a household, C lives in another one, D has none.
--
-- Contract pinned here:
--   * every signed-in user reads every page and can add one, household or not,
--   * only the author and their partner edit or remove a page,
--   * the author is decided by the database, never by the client,
--   * only http(s) addresses are stored, without duplicates.

\pset format unaligned

BEGIN;
truncate table public.households cascade;
truncate table public.profiles cascade;
truncate table auth.users cascade;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'a@example.com', '{"display_name":"A"}'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'b@example.com', '{"display_name":"B"}'),
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3', 'c@example.com', '{"display_name":"C"}'),
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd4', 'd@example.com', '{"display_name":"D"}');

insert into public.households (id, name) values
  ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'Hogar de A y B'),
  ('cccccccc-2222-4222-8222-cccccccccccc', 'Hogar de C');

update public.profiles set household_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
  where id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
               'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2');
update public.profiles set household_id = 'cccccccc-2222-4222-8222-cccccccccccc'
  where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
COMMIT;

-- S1-S6: A adds a page; invalid rows are rejected
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
insert into public.watch_sites (name, url) values ('Uno', 'https://uno.example/');
select 'S1 author_filled_in' as tag, created_by as got,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' as expected from public.watch_sites;

SAVEPOINT s;
insert into public.watch_sites (name, url) values ('Otra vez', 'https://uno.example/');
select 'S2 duplicate_rejected' as tag, 'accepted' as got, 'rejected' as expected;
ROLLBACK TO SAVEPOINT s;
insert into public.watch_sites (name, url) values ('Malo', 'javascript:alert(1)');
select 'S3 script_url_rejected' as tag, 'accepted' as got, 'rejected' as expected;
ROLLBACK TO SAVEPOINT s;
insert into public.watch_sites (name, url) values ('  ', 'https://vacio.example/');
select 'S4 blank_name_rejected' as tag, 'accepted' as got, 'rejected' as expected;
ROLLBACK TO SAVEPOINT s;
insert into public.watch_sites (created_by, name, url)
  values ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3', 'Intruso', 'https://intruso.example/');
select 'S5 foreign_author_rejected' as tag, 'accepted' as got, 'rejected' as expected;
ROLLBACK TO SAVEPOINT s;
select 'S6 only_valid_row_stored' as tag, count(*) as got, 1 as expected
  from public.watch_sites;
COMMIT;

-- S7-S8: B (partner) edits A's page, but cannot change its author
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
with q as (
  update public.watch_sites set name = 'Uno editado' returning name
)
select 'S7 partner_edits' as tag, name as got, 'Uno editado' as expected from q;
SAVEPOINT s;
update public.watch_sites set created_by = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
select 'S8 author_change_rejected' as tag, 'accepted' as got, 'rejected' as expected;
ROLLBACK TO SAVEPOINT s;
COMMIT;

-- S9-S12: C (another household) reads the page but cannot touch or repeat it
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
select 'S9 other_household_reads' as tag, name as got, 'Uno editado' as expected
  from public.watch_sites;
with q as (update public.watch_sites set name = 'x' returning 1)
select 'S10 other_household_updates_none' as tag, count(*) as got, 0 as expected from q;
with q as (delete from public.watch_sites returning 1)
select 'S11 other_household_deletes_none' as tag, count(*) as got, 0 as expected from q;
SAVEPOINT s;
insert into public.watch_sites (name, url) values ('Uno', 'https://uno.example/');
select 'S12 global_duplicate_rejected' as tag, 'accepted' as got, 'rejected' as expected;
ROLLBACK TO SAVEPOINT s;
COMMIT;

-- S13-S15: D, without a household, reads, adds and manages only their own page
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';
insert into public.watch_sites (name, url) values ('Dos', 'https://dos.example/');
select 'S13 no_household_reads_and_adds' as tag, count(*) as got, 2 as expected
  from public.watch_sites;
with q as (update public.watch_sites set name = 'Dos editado' returning name)
select 'S14 no_household_edits_own' as tag, string_agg(name, ',') as got,
  'Dos editado' as expected from q;
COMMIT;
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select 'S15 everyone_sees_it' as tag, count(*) as got, 1 as expected
  from public.watch_sites where url = 'https://dos.example/';
COMMIT;

-- S16: anon has no access
BEGIN;
set local role anon;
SAVEPOINT s;
select 'S16 anon_rejected' as tag, 'accepted' as got, 'rejected' as expected
  from public.watch_sites;
ROLLBACK TO SAVEPOINT s;
COMMIT;

-- S17-S18: the partner removes the household's page; the other one stays
BEGIN;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
with q as (delete from public.watch_sites returning 1)
select 'S17 partner_deletes' as tag, count(*) as got, 1 as expected from q;
COMMIT;
select 'S18 other_page_kept' as tag, url as got, 'https://dos.example/' as expected
  from public.watch_sites;

-- S19: a page outlives its author's account
delete from auth.users where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';
select 'S19 page_outlives_author' as tag, count(*) as got, 1 as expected
  from public.watch_sites where created_by is null;

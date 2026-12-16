-- Row-level security and privilege tests (plan S11).
-- Runs inside ONE transaction that is rolled back: it creates two throwaway auth
-- users, data for them, checks what each role can and can't do, and leaves nothing.
-- Output: one row per check with pass = true/false.
begin;

create temp table _r (label text, got text, expected text) on commit drop;
grant all on _r to anon, authenticated;

-- Runs one statement as the current role and records "ok:<rows>" or "err:<sqlstate>".
create function pg_temp.t(p_label text, p_sql text, p_expected text) returns void language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  insert into _r values (p_label, 'ok:' || n, p_expected);
exception when others then
  insert into _r values (p_label, 'err:' || sqlstate, p_expected);
end $$;
-- Records the value of a scalar query.
create function pg_temp.v(p_label text, p_sql text, p_expected text) returns void language plpgsql as $$
declare x text;
begin
  execute p_sql into x;
  insert into _r values (p_label, coalesce(x, 'null'), p_expected);
exception when others then
  insert into _r values (p_label, 'err:' || sqlstate, p_expected);
end $$;
grant execute on function pg_temp.t(text, text, text), pg_temp.v(text, text, text) to anon, authenticated;

-- Fixtures (as postgres) ------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'rls-a@dev.cfpp.local', '{"full_name":"RLS A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'rls-b@dev.cfpp.local', '{"full_name":"RLS B"}');

create temp table _ids on commit drop as
select (select id from public.courses where semester = '202601' order by number limit 1) as course_id;
grant select on _ids to anon, authenticated;

insert into public.enrollments (user_id, course_id, source)
select 'aaaaaaaa-0000-4000-8000-000000000001', course_id, 'manual' from _ids;

insert into public.assignments (id, semester, course_id, source, external_id, title, due_at)
select 'cccccccc-0000-4000-8000-000000000003', '202601', course_id, 'manual', 'rls-test', 'RLS test HW', now() + interval '3 days' from _ids;

insert into public.feeds (id, user_id, kind, semester, secret_id, display_mask, host)
values ('dddddddd-0000-4000-8000-000000000004', 'bbbbbbbb-0000-4000-8000-000000000002', 'moodle', '202601', gen_random_uuid(), 'mask', 'moodle26.technion.ac.il');

insert into public.assignment_states (assignment_id, owner_user_id, status, progress)
values ('cccccccc-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'in_progress', 30);

insert into public.notifications (user_id, kind, payload)
values ('aaaaaaaa-0000-4000-8000-000000000001', 'test', '{}');

-- anon -----------------------------------------------------------------------
set local role anon;
select pg_temp.t('anon cannot read profiles', 'select * from public.profiles', 'err:42501');
select pg_temp.t('anon cannot read courses', 'select * from public.courses', 'err:42501');
select pg_temp.t('anon cannot call rate_limit_hit', $q$select public.rate_limit_hit('x', 60, 1)$q$, 'err:42501');
reset role;

-- user A ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);

select pg_temp.v('A sees only own profile', 'select count(*) from public.profiles', '1');
select pg_temp.t('A updates own display_name', $q$update public.profiles set display_name = 'A2' where id = 'aaaaaaaa-0000-4000-8000-000000000001'$q$, 'ok:1');
select pg_temp.t('A cannot change own role', $q$update public.profiles set role = 'admin' where id = 'aaaaaaaa-0000-4000-8000-000000000001'$q$, 'err:42501');
select pg_temp.t('A cannot verify themselves', $q$update public.profiles set technion_verified_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000001'$q$, 'err:42501');
select pg_temp.t('A cannot update B profile', $q$update public.profiles set display_name = 'x' where id = 'bbbbbbbb-0000-4000-8000-000000000002'$q$, 'ok:0');
select pg_temp.v('A reads the catalog', 'select (count(*) > 0)::text from public.courses', 'true');
select pg_temp.t('A cannot write the catalog', $q$update public.courses set name_he = 'x'$q$, 'err:42501');
select pg_temp.v('A sees enrolled-course assignment', 'select count(*) from public.assignments', '1');
select pg_temp.v('A sees no feeds of B', 'select count(*) from public.feeds', '0');
select pg_temp.t('A cannot insert a feed', $q$insert into public.feeds (user_id, kind, secret_id, display_mask, host) values ('aaaaaaaa-0000-4000-8000-000000000001', 'moodle', gen_random_uuid(), 'm', 'h')$q$, 'err:42501');
select pg_temp.v('A sees own state', 'select count(*) from public.assignment_states', '1');
select pg_temp.t('A adds a work block', $q$insert into public.work_blocks (user_id, assignment_id, starts_at, ends_at) values ('aaaaaaaa-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000003', now(), now() + interval '1 hour')$q$, 'ok:1');
select pg_temp.t('A cannot add a block for B', $q$insert into public.work_blocks (user_id, assignment_id, starts_at, ends_at) values ('bbbbbbbb-0000-4000-8000-000000000002', 'cccccccc-0000-4000-8000-000000000003', now(), now() + interval '1 hour')$q$, 'err:42501');
select pg_temp.t('A adds a manual override', $q$insert into public.user_assignment_overrides (user_id, assignment_id, due_at, origin) values ('aaaaaaaa-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000003', now() + interval '5 days', 'manual')$q$, 'ok:1');
select pg_temp.t('A cannot forge a feed override', $q$update public.user_assignment_overrides set origin = 'feed'$q$, 'err:42501');
select pg_temp.t('A cannot enroll B', $q$insert into public.enrollments (user_id, course_id, source) select 'bbbbbbbb-0000-4000-8000-000000000002', course_id, 'manual' from _ids$q$, 'err:42501');
select pg_temp.t('A marks a notification read', $q$update public.notifications set read_at = now()$q$, 'ok:1');
select pg_temp.t('A cannot edit notification payload', $q$update public.notifications set payload = '{"x":1}'$q$, 'err:42501');
select pg_temp.t('A cannot read feed_observations', 'select * from public.feed_observations', 'err:42501');
select pg_temp.t('A cannot read app_config', 'select * from public.app_config', 'err:42501');
select pg_temp.t('A cannot read rate_limits', 'select * from public.rate_limits', 'err:42501');
select pg_temp.t('A cannot read a feed secret', $q$select public.read_feed_secret('dddddddd-0000-4000-8000-000000000004')$q$, 'err:42501');
select pg_temp.t('A cannot create a feed via RPC', $q$select public.create_feed('aaaaaaaa-0000-4000-8000-000000000001', 'moodle', '202601', 's', 'm', 'h')$q$, 'err:42501');
select pg_temp.t('A cannot store a Moodle token via RPC', $q$select public.create_feed('aaaaaaaa-0000-4000-8000-000000000001', 'moodle_ws', '202601', 's', 'm', 'h')$q$, 'err:42501');
select pg_temp.t('A cannot apply Moodle status', $q$select public.ingest_apply_moodle_status('dddddddd-0000-4000-8000-000000000004', '{}', '{900101}')$q$, 'err:42501');
select pg_temp.t('A cannot read Google secret pointer', 'select refresh_secret_id from public.google_integrations', 'err:42501');
select pg_temp.v('A pulse hides counts below k=5', $q$select coalesce(public.assignment_pulse('cccccccc-0000-4000-8000-000000000003') ->> 'started', 'hidden')$q$, 'hidden');
select pg_temp.v('A pulse reports k', $q$select public.assignment_pulse('cccccccc-0000-4000-8000-000000000003') ->> 'k'$q$, '5');
reset role;

-- user B ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);

select pg_temp.v('B sees own feed', 'select count(*) from public.feeds', '1');
select pg_temp.v('B does not see A assignment (not enrolled)', 'select count(*) from public.assignments', '0');
select pg_temp.v('B does not see A state', 'select count(*) from public.assignment_states', '0');
select pg_temp.v('B does not see A blocks', 'select count(*) from public.work_blocks', '0');
select pg_temp.v('B does not see A notifications', 'select count(*) from public.notifications', '0');
select pg_temp.t('B cannot add state for unenrolled assignment', $q$insert into public.assignment_states (assignment_id, owner_user_id) values ('cccccccc-0000-4000-8000-000000000003', 'bbbbbbbb-0000-4000-8000-000000000002')$q$, 'err:42501');
select pg_temp.v('B pulse on unenrolled assignment is null', $q$select coalesce(public.assignment_pulse('cccccccc-0000-4000-8000-000000000003')::text, 'null')$q$, 'null');
select pg_temp.t('B cannot delete A state', 'delete from public.assignment_states', 'ok:0');
reset role;

select label, got, expected, got = expected as pass from _r order by pass, label;
rollback;

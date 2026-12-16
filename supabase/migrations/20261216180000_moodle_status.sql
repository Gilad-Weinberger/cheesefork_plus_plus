-- Phase B: Moodle submission status (docs/ingestion.md "Submitted tracking").
-- A `moodle_ws` feed holds the student's Moodle mobile web-service token in Vault, like
-- every other feed secret (create_feed / read_feed_secret / the delete trigger). The
-- server polls it and applies only the outcome here; Moodle's answers are never stored.

alter type public.feed_kind add value if not exists 'moodle_ws';

-- auto_moodle: set by the poll. manual_over_auto: the student changed a state the poll had
-- set, so the poll leaves that assignment alone from then on.
alter table public.assignment_states drop constraint assignment_states_status_source_check;
alter table public.assignment_states add constraint assignment_states_status_source_check
  check (status_source in ('manual','auto_grpp','auto_extension','auto_moodle','manual_over_auto'));

update public.app_config
set value = value || jsonb_build_object('moodle_ws', jsonb_build_array('^moodle\d{2}\.technion\.ac\.il$')),
    updated_at = now()
where key = 'allowed_hosts';

-- Applies one poll to the feed owner's own states. Only assignments of courses they are
-- enrolled in, in the feed's semester, matched by Moodle event id (assignments.external_id).
-- - submitted: set Submitted / 100 %, unless already Submitted or the student overrode us
-- - pending:   undo only a Submitted that this poll set itself (a withdrawn submission)
-- Personal status never goes to assignment_versions: that history is shared course-wide.
create function public.ingest_apply_moodle_status(p_feed_id uuid, p_submitted text[], p_pending text[])
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_sem  text;
  v_sub  int := 0;
  v_rev  int := 0;
begin
  select f.user_id, f.semester into v_user, v_sem
  from public.feeds f
  where f.id = p_feed_id and f.kind::text = 'moodle_ws';
  if v_user is null then
    raise exception 'status feed % not found', p_feed_id using errcode = 'P0002';
  end if;

  with targets as (
    select a.id
    from public.assignments a
    join public.enrollments e on e.course_id = a.course_id and e.user_id = v_user
    where a.semester = v_sem
      and a.source = 'moodle'
      and a.removed_at is null
      and a.external_id = any(coalesce(p_submitted, '{}'))
  ),
  upd as (
    update public.assignment_states s
    set status = 'submitted', progress = 100, status_source = 'auto_moodle',
        version = s.version + 1, updated_at = now(), updated_by = v_user
    from targets t
    where s.assignment_id = t.id
      and s.owner_user_id = v_user
      and s.archived_at is null
      and s.status <> 'submitted'
      and s.status_source <> 'manual_over_auto'
    returning s.id
  ),
  ins as (
    insert into public.assignment_states (assignment_id, owner_user_id, status, progress, status_source, updated_by, version)
    select t.id, v_user, 'submitted', 100, 'auto_moodle', v_user, 1
    from targets t
    where not exists (
      select 1 from public.assignment_states s
      where s.assignment_id = t.id and s.owner_user_id = v_user and s.archived_at is null
    )
    on conflict do nothing
    returning id
  )
  select (select count(*) from upd) + (select count(*) from ins) into v_sub;

  with rev as (
    update public.assignment_states s
    set status = 'final_touches', progress = 90,
        version = s.version + 1, updated_at = now(), updated_by = v_user
    from public.assignments a
    where s.assignment_id = a.id
      and a.semester = v_sem
      and a.source = 'moodle'
      and a.external_id = any(coalesce(p_pending, '{}'))
      and s.owner_user_id = v_user
      and s.archived_at is null
      and s.status = 'submitted'
      and s.status_source = 'auto_moodle'
    returning s.id
  )
  select count(*) into v_rev from rev;

  return jsonb_build_object('submitted', v_sub, 'reverted', v_rev);
end;
$$;

revoke all on function public.ingest_apply_moodle_status(uuid, text[], text[]) from public, anon, authenticated;
grant execute on function public.ingest_apply_moodle_status(uuid, text[], text[]) to service_role;

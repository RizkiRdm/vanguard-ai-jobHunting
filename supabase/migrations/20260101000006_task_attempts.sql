-- Attempt counting: tasks.attempts counts FAILED executions.
--
-- Previously claim_task incremented attempts on every claim, so resuming a
-- task after human input or approval consumed a failure retry even though no
-- execution had failed. Now:
--   * claim_task does not increment.
--   * retry_task increments when an execution fails; the task is requeued
--     while the new count is below max_attempts, otherwise marked failed.
--   * reclaim_expired_tasks increments for a crashed execution in both
--     branches, with the same threshold and backoff (least(60, 5 * attempts))
--     as queue.retryTask in TS.
-- max_attempts is set from TASK_MAX_ATTEMPTS at task creation (default 3),
-- so an always-failing task executes exactly max_attempts times. Human-input
-- pauses never increment, so park/resume cycles cannot exhaust retries.
--
-- Apply together with the matching server deploy: during a transition
-- window old workers would pass a claim-time attempts snapshot as backoff.

create or replace function public.claim_task(p_worker text, p_lease_seconds integer)
returns setof public.tasks
language plpgsql
as $$
declare
  v_task public.tasks;
begin
  select *
    into v_task
    from public.tasks
   where status = 'queued'
     and next_run_at <= now()
   order by created_at
   for update skip locked
   limit 1;

  if v_task.id is null then
    return;
  end if;

  update public.tasks
     set status = 'running',
         worker_id = p_worker,
         started_at = coalesce(started_at, now()),
         heartbeat_at = now(),
         lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         finished_at = null,
         updated_at = now()
   where id = v_task.id
   returning * into v_task;

  return next v_task;
end;
$$;

-- Records one failed execution; requeues below max_attempts, else fails.
create or replace function public.retry_task(
  p_task uuid,
  p_worker text,
  p_error text,
  p_backoff_seconds integer
)
returns boolean
language plpgsql
as $$
declare
  v_attempts integer;
  v_max_attempts integer;
begin
  select attempts, max_attempts
    into v_attempts, v_max_attempts
    from public.tasks
   where id = p_task
     and worker_id = p_worker;
  if v_attempts is null then
    return false;
  end if;

  v_attempts := v_attempts + 1;
  if v_attempts < v_max_attempts then
    update public.tasks
       set status = 'queued',
           attempts = v_attempts,
           error = p_error,
           worker_id = null,
           lease_expires_at = null,
           heartbeat_at = null,
           next_run_at = now() + make_interval(secs => p_backoff_seconds),
           updated_at = now()
     where id = p_task and worker_id = p_worker;
  else
    update public.tasks
       set status = 'failed',
           attempts = v_attempts,
           error = p_error,
           worker_id = null,
           lease_expires_at = null,
           heartbeat_at = null,
           finished_at = now(),
           updated_at = now()
     where id = p_task and worker_id = p_worker;
  end if;

  return true;
end;
$$;

-- Returns abandoned running tasks to the queue (or fails them when out of
-- attempts). A reclaimed execution counts as a failed attempt.
create or replace function public.reclaim_expired_tasks()
returns integer
language plpgsql
as $$
declare
  v_count integer;
begin
  with expired as (
    select id
      from public.tasks
     where status = 'running'
       and lease_expires_at is not null
       and lease_expires_at < now()
     for update skip locked
  ),
  requeued as (
    update public.tasks t
       set status = 'queued',
           attempts = t.attempts + 1,
           worker_id = null,
           lease_expires_at = null,
           heartbeat_at = null,
           error = coalesce(t.error, 'Worker lease expired; task requeued.'),
           next_run_at = now() + make_interval(secs => least(60, 5 * (t.attempts + 1))),
           updated_at = now()
      from expired e
     where t.id = e.id
       and t.attempts + 1 < t.max_attempts
    returning t.id
  ),
  failed as (
    update public.tasks t
       set status = 'failed',
           attempts = t.attempts + 1,
           worker_id = null,
           lease_expires_at = null,
           heartbeat_at = null,
           error = coalesce(t.error, 'Worker lease expired and retry limit reached.'),
           finished_at = now(),
           updated_at = now()
      from expired e
     where t.id = e.id
       and t.attempts + 1 >= t.max_attempts
    returning t.id
  )
  select count(*) into v_count from requeued;

  return v_count;
end;
$$;

-- CREATE OR REPLACE keeps existing grants; re-pin search_path per hardening.
alter function public.claim_task(text, integer) set search_path = '';
alter function public.retry_task(uuid, text, text, integer) set search_path = '';
alter function public.reclaim_expired_tasks() set search_path = '';

-- A user-paused or retired employee must never have queued work claimed.
-- Preserve the job in the queue until the owner reactivates the employee.

create or replace function public.claim_next_agent_job(
  p_worker_id text,
  p_lease_seconds integer default 300
)
returns setof public.agent_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.agent_jobs%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Only a trusted worker may claim jobs';
  end if;

  if p_worker_id is null or length(trim(p_worker_id)) = 0 or length(p_worker_id) > 160 then
    raise exception 'A valid worker identifier is required';
  end if;

  with exhausted as (
    update public.agent_jobs
    set status = 'failed',
        locked_at = null,
        locked_by = null,
        lease_expires_at = null,
        last_error = coalesce(last_error, 'Lease expired after maximum attempts')
    where status = 'running'
      and lease_expires_at <= now()
      and attempts >= max_attempts
    returning id
  )
  update public.agent_job_attempts
  set status = 'failed',
      finished_at = now(),
      error = coalesce(error, 'Worker lease expired after maximum attempts')
  where job_id in (select id from exhausted)
    and status = 'running';

  with candidate as (
    select j.id,
           greatest(
             j.attempts,
             coalesce((
               select max(a.attempt_number)
               from public.agent_job_attempts a
               where a.job_id = j.id
             ), 0)
           ) + 1 as next_attempt
    from public.agent_jobs j
    where (
      (j.status = 'queued' and j.run_at <= now())
      or (j.status = 'running' and j.lease_expires_at <= now() and j.attempts < j.max_attempts)
    )
    and (
      j.agent_id is null
      or exists (
        select 1 from public.agents a
        where a.id = j.agent_id
          and a.owner_id = j.owner_id
          and a.status in ('ready','queued','working')
      )
    )
    order by j.priority desc, j.run_at asc, j.created_at asc
    for update of j skip locked
    limit 1
  )
  update public.agent_jobs j
  set status = 'running',
      attempts = candidate.next_attempt,
      locked_at = now(),
      locked_by = p_worker_id,
      lease_expires_at = now() + make_interval(
        secs => least(greatest(coalesce(p_lease_seconds, 300), 30), 3600)
      )
  from candidate
  where j.id = candidate.id
  returning j.* into v_job;

  if not found then return; end if;

  update public.agent_job_attempts
  set status = 'failed',
      finished_at = now(),
      error = coalesce(error, 'Worker lease expired')
  where job_id = v_job.id
    and status = 'running';

  insert into public.agent_job_attempts (
    job_id, owner_id, attempt_number, worker_id, status
  ) values (
    v_job.id, v_job.owner_id, v_job.attempts, p_worker_id, 'running'
  );

  return next v_job;
  return;
end;
$$;

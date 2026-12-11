-- Honor provider Retry-After hints instead of retrying every minute.
-- This prevents exhausting daily free-tier quotas through rapid retries.

create or replace function public.finish_agent_job(
  p_job_id uuid,
  p_worker_id text,
  p_succeeded boolean,
  p_result jsonb default '{}'::jsonb,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_job public.agent_jobs%rowtype;
  v_delay integer;
  v_retry_match text[];
  v_error text := coalesce(p_error, 'Worker failed without details');
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Only a trusted worker may finish jobs';
  end if;
  if p_result is not null and jsonb_typeof(p_result) <> 'object' then
    raise exception 'Job result must be a JSON object';
  end if;

  v_retry_match := regexp_match(v_error, 'retry in ([0-9]+)h([0-9]+)m([0-9]+(?:\.[0-9]+)?)s', 'i');
  if v_retry_match is not null then
    v_delay := least(86400, greatest(30, ceil(
      v_retry_match[1]::numeric * 3600 +
      v_retry_match[2]::numeric * 60 +
      v_retry_match[3]::numeric
    )::integer));
  else
    v_retry_match := regexp_match(v_error, 'retry in ([0-9]+(?:\.[0-9]+)?)s', 'i');
    if v_retry_match is not null then
      v_delay := least(86400, greatest(30, ceil(v_retry_match[1]::numeric)::integer));
    else
      v_delay := (30 * power(2, least(greatest(attempts - 1, 0), 6)))::integer;
    end if;
  end if;

  update public.agent_jobs
  set status = case when p_succeeded then 'succeeded' when attempts >= max_attempts then 'failed' else 'queued' end,
      run_at = case when not p_succeeded and attempts < max_attempts then now() + make_interval(secs => v_delay) else run_at end,
      locked_at = null, locked_by = null, lease_expires_at = null,
      result = case when p_succeeded then coalesce(p_result, '{}'::jsonb) else result end,
      last_error = case when p_succeeded then null else left(v_error, 4000) end,
      updated_at = now()
  where id = p_job_id and status = 'running' and locked_by = p_worker_id
  returning * into v_job;

  if not found then return false; end if;

  update public.agent_job_attempts
  set status = case when p_succeeded then 'succeeded' else 'failed' end,
      finished_at = now(),
      result = case when p_succeeded then coalesce(p_result, '{}'::jsonb) else null end,
      error = case when p_succeeded then null else left(v_error, 4000) end
  where job_id = v_job.id and attempt_number = v_job.attempts
    and worker_id = p_worker_id and status = 'running';

  return true;
end;
$function$;

-- Durable queue for trusted background workers.
-- Apply after the initial office schema and auth profile trigger migrations.
create table if not exists public.agent_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid,
  agent_id uuid,
  job_type text not null,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  status text not null default 'queued'
    check (status in ('queued','running','succeeded','failed','cancelled')),
  priority integer not null default 0,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  run_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  lease_expires_at timestamptz,
  idempotency_key text,
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  constraint agent_jobs_task_owner_fk
    foreign key (task_id, owner_id) references public.tasks(id, owner_id) on delete set null (task_id),
  constraint agent_jobs_agent_owner_fk
    foreign key (agent_id, owner_id) references public.agents(id, owner_id) on delete set null (agent_id),
  constraint agent_jobs_lease_consistency check (
    (status = 'running' and locked_at is not null and locked_by is not null and lease_expires_at is not null)
    or
    (status <> 'running' and locked_at is null and locked_by is null and lease_expires_at is null)
  )
);

create unique index if not exists agent_jobs_idempotency_idx
  on public.agent_jobs(owner_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists agent_jobs_claim_idx
  on public.agent_jobs(priority desc, run_at, created_at)
  where status = 'queued';
create index if not exists agent_jobs_expired_lease_idx
  on public.agent_jobs(lease_expires_at)
  where status = 'running';

create table if not exists public.agent_job_attempts (
  id bigint generated always as identity primary key,
  job_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  attempt_number integer not null,
  worker_id text not null,
  status text not null check (status in ('running','succeeded','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  error text,
  foreign key (job_id, owner_id) references public.agent_jobs(id, owner_id) on delete cascade,
  unique (job_id, attempt_number)
);
create index if not exists agent_job_attempts_owner_idx
  on public.agent_job_attempts(owner_id, started_at desc);

drop trigger if exists agent_jobs_set_updated_at on public.agent_jobs;
create trigger agent_jobs_set_updated_at before update on public.agent_jobs
for each row execute function public.set_updated_at();

alter table public.agent_jobs enable row level security;
alter table public.agent_job_attempts enable row level security;

drop policy if exists "owner reads agent jobs" on public.agent_jobs;
create policy "owner reads agent jobs" on public.agent_jobs
  for select to authenticated using (owner_id = auth.uid());
drop policy if exists "owner reads agent job attempts" on public.agent_job_attempts;
create policy "owner reads agent job attempts" on public.agent_job_attempts
  for select to authenticated using (owner_id = auth.uid());

-- The browser can inspect queue state, but only a trusted server can enqueue,
-- claim, complete, retry, or cancel jobs.
grant select on public.agent_jobs, public.agent_job_attempts to authenticated;
grant all on public.agent_jobs, public.agent_job_attempts to service_role;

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
  where job_id in (select id from exhausted) and status = 'running';

  with candidate as (
    select id
    from public.agent_jobs
    where (status = 'queued' and run_at <= now())
       or (status = 'running' and lease_expires_at <= now() and attempts < max_attempts)
    order by priority desc, run_at asc, created_at asc
    for update skip locked
    limit 1
  )
  update public.agent_jobs j
  set status = 'running',
      attempts = j.attempts + 1,
      locked_at = now(),
      locked_by = p_worker_id,
      lease_expires_at = now() + make_interval(secs => least(greatest(coalesce(p_lease_seconds, 300), 30), 3600))
  from candidate
  where j.id = candidate.id
  returning j.* into v_job;

  if not found then
    return;
  end if;

  update public.agent_job_attempts
  set status = 'failed',
      finished_at = now(),
      error = coalesce(error, 'Worker lease expired')
  where job_id = v_job.id and status = 'running';

  insert into public.agent_job_attempts (
    job_id, owner_id, attempt_number, worker_id, status
  ) values (
    v_job.id, v_job.owner_id, v_job.attempts, p_worker_id, 'running'
  );

  return next v_job;
  return;
end;
$$;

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
as $$
declare
  v_job public.agent_jobs%rowtype;
  v_next_status text;
  v_delay integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Only a trusted worker may finish jobs';
  end if;
  if p_result is not null and jsonb_typeof(p_result) <> 'object' then
    raise exception 'Job result must be a JSON object';
  end if;

  update public.agent_jobs
  set status = case
        when p_succeeded then 'succeeded'
        when attempts >= max_attempts then 'failed'
        else 'queued'
      end,
      run_at = case
        when not p_succeeded and attempts < max_attempts
          then now() + make_interval(secs => (30 * power(2, least(attempts - 1, 6)))::integer)
        else run_at
      end,
      locked_at = null,
      locked_by = null,
      lease_expires_at = null,
      result = case when p_succeeded then coalesce(p_result, '{}'::jsonb) else result end,
      last_error = case when p_succeeded then null else left(coalesce(p_error, 'Worker failed without details'), 4000) end,
      updated_at = now()
  where id = p_job_id
    and status = 'running'
    and locked_by = p_worker_id
  returning * into v_job;

  if not found then
    return false;
  end if;

  update public.agent_job_attempts
  set status = case when p_succeeded then 'succeeded' else 'failed' end,
      finished_at = now(),
      result = case when p_succeeded then coalesce(p_result, '{}'::jsonb) else null end,
      error = case when p_succeeded then null else left(coalesce(p_error, 'Worker failed without details'), 4000) end
  where job_id = v_job.id
    and attempt_number = v_job.attempts
    and worker_id = p_worker_id
    and status = 'running';

  return true;
end;
$$;

revoke all on function public.claim_next_agent_job(text, integer) from public, anon, authenticated;
revoke all on function public.finish_agent_job(uuid, text, boolean, jsonb, text) from public, anon, authenticated;
grant execute on function public.claim_next_agent_job(text, integer) to service_role;
grant execute on function public.finish_agent_job(uuid, text, boolean, jsonb, text) to service_role;

-- My Virtual Office: instalación completa de la base de datos.
-- Ejecutar una sola vez en Supabase > SQL Editor > New query.
-- Incluye esquema, perfiles de autenticación y cola de trabajos.

-- My Virtual Office: initial Supabase data model
-- Apply once in Supabase SQL Editor. Never put service-role keys in the browser.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.departments (
  slug text primary key,
  name text not null,
  description text not null default '',
  sort_order integer not null default 0,
  active boolean not null default true
);

insert into public.departments (slug, name, description, sort_order) values
 ('direccion-general','Dirección general','Coordinación, prioridades y supervisión.',1),
 ('editorial-contenidos','Editorial y contenidos','Desarrollo, edición y control de calidad de libros.',2),
 ('creatividad-guion','Creatividad y guion','Ideas, investigación, estructuras y guiones.',3),
 ('arte-diseno','Arte y diseño','Cubiertas, identidad visual y maquetación.',4),
 ('produccion-audiovisual','Producción audiovisual','Vídeo, audio y piezas audiovisuales.',5),
 ('marketing-crecimiento','Marketing y crecimiento','Estrategia de lanzamiento y adquisición.',6),
 ('redes-comunidad','Redes y comunidad','Canales, publicaciones y comunidad.',7),
 ('comercial-ventas','Comercial y ventas','Distribución, oportunidades y ventas.',8),
 ('operaciones-sistemas','Operaciones y sistemas','Herramientas, automatizaciones e infraestructura.',9),
 ('administracion-finanzas','Administración y finanzas','Presupuestos, costes y control administrativo.',10)
on conflict (slug) do update set
 name = excluded.name,
 description = excluded.description,
 sort_order = excluded.sort_order;

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  project_type text not null default 'book',
  description text not null default '',
  status text not null default 'planning'
    check (status in ('planning','active','paused','completed','archived')),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  department_id text not null references public.departments(slug),
  name text not null,
  role text not null default '',
  provider_key text,
  status text not null default 'planned'
    check (status in ('planned','ready','working','paused','error','retired')),
  configuration jsonb not null default '{}'::jsonb
    check (jsonb_typeof(configuration) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  department_id text not null references public.departments(slug),
  agent_id uuid,
  title text not null,
  description text not null default '',
  status text not null default 'backlog'
    check (status in ('backlog','todo','in_progress','blocked','review','done','cancelled')),
  priority text not null default 'normal'
    check (priority in ('low','normal','high','urgent')),
  due_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  constraint tasks_project_owner_fk
    foreign key (project_id, owner_id) references public.projects(id, owner_id) on delete set null (project_id),
  constraint tasks_agent_owner_fk
    foreign key (agent_id, owner_id) references public.agents(id, owner_id) on delete set null (agent_id)
);

create table if not exists public.deliverables (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  task_id uuid,
  title text not null,
  deliverable_type text not null default 'document',
  storage_path text,
  status text not null default 'draft'
    check (status in ('draft','in_review','approved','published','archived')),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint deliverables_project_owner_fk
    foreign key (project_id, owner_id) references public.projects(id, owner_id) on delete set null (project_id),
  constraint deliverables_task_owner_fk
    foreign key (task_id, owner_id) references public.tasks(id, owner_id) on delete set null (task_id)
);

create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  category text not null
    check (category in ('expense','publication','external_commitment')),
  title text not null,
  description text not null default '',
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object'),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','cancelled')),
  requested_by text not null default 'director-general',
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  actor_type text not null check (actor_type in ('user','agent','system')),
  actor_id text,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists projects_owner_updated_idx on public.projects(owner_id, updated_at desc);
create index if not exists agents_owner_department_idx on public.agents(owner_id, department_id);
create index if not exists tasks_owner_status_idx on public.tasks(owner_id, status);
create index if not exists tasks_project_idx on public.tasks(project_id);
create index if not exists deliverables_owner_project_idx on public.deliverables(owner_id, project_id);
create index if not exists approvals_owner_status_idx on public.approvals(owner_id, status, created_at desc);
create index if not exists activity_logs_owner_created_idx on public.activity_logs(owner_id, created_at desc);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
drop trigger if exists projects_set_updated_at on public.projects;
create trigger projects_set_updated_at before update on public.projects
for each row execute function public.set_updated_at();
drop trigger if exists agents_set_updated_at on public.agents;
create trigger agents_set_updated_at before update on public.agents
for each row execute function public.set_updated_at();
drop trigger if exists tasks_set_updated_at on public.tasks;
create trigger tasks_set_updated_at before update on public.tasks
for each row execute function public.set_updated_at();
drop trigger if exists deliverables_set_updated_at on public.deliverables;
create trigger deliverables_set_updated_at before update on public.deliverables
for each row execute function public.set_updated_at();
drop trigger if exists approvals_set_updated_at on public.approvals;
create trigger approvals_set_updated_at before update on public.approvals
for each row execute function public.set_updated_at();

-- Only a trusted server using the service role may record a decision.
create or replace function public.protect_approval_decision()
returns trigger language plpgsql as $$
begin
  if auth.role() is distinct from 'service_role' then
    if tg_op = 'INSERT' then
      if new.status <> 'pending' or new.decided_at is not null or new.decision_note is not null then
        raise exception 'New approval requests must start pending and undecided';
      end if;
    elsif new.status is distinct from old.status
       or new.decided_at is distinct from old.decided_at
       or new.decision_note is distinct from old.decision_note then
      raise exception 'Approval decisions must be processed by the trusted server';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists approvals_protect_decision on public.approvals;
create trigger approvals_protect_decision before insert or update on public.approvals
for each row execute function public.protect_approval_decision();

-- Enable row-level security on every user-owned table.
alter table public.profiles enable row level security;
alter table public.departments enable row level security;
alter table public.projects enable row level security;
alter table public.agents enable row level security;
alter table public.tasks enable row level security;
alter table public.deliverables enable row level security;
alter table public.approvals enable row level security;
alter table public.activity_logs enable row level security;

drop policy if exists "profile owner reads" on public.profiles;
create policy "profile owner reads" on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists "profile owner inserts" on public.profiles;
create policy "profile owner inserts" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "profile owner updates" on public.profiles;
create policy "profile owner updates" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "authenticated read departments" on public.departments;
create policy "authenticated read departments" on public.departments for select to authenticated using (true);

drop policy if exists "owner manages projects" on public.projects;
create policy "owner manages projects" on public.projects for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "owner manages agents" on public.agents;
create policy "owner manages agents" on public.agents for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "owner manages tasks" on public.tasks;
create policy "owner manages tasks" on public.tasks for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "owner manages deliverables" on public.deliverables;
create policy "owner manages deliverables" on public.deliverables for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "owner manages approvals" on public.approvals;
drop policy if exists "owner reads approvals" on public.approvals;
create policy "owner reads approvals" on public.approvals for select to authenticated using (owner_id = auth.uid());
drop policy if exists "owner creates pending approvals" on public.approvals;
create policy "owner creates pending approvals" on public.approvals for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "owner reads activity log" on public.activity_logs;
create policy "owner reads activity log" on public.activity_logs for select to authenticated using (owner_id = auth.uid());

-- Grant only the client permissions needed; activity log writes remain server-only.
grant select, insert, update on public.profiles to authenticated;
grant select on public.departments to authenticated;
grant select, insert, update, delete on public.projects, public.agents, public.tasks, public.deliverables to authenticated;
grant select, insert on public.approvals to authenticated;
grant select on public.activity_logs to authenticated;


-- Automatically create a profile when a Supabase Auth user is created.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', '')
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user_profile() from public;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_user_profile();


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


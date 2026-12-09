-- My Virtual Office durable workspace schema.
-- Prepared for Supabase PostgreSQL; NOT YET APPLIED.
-- All rows are owner-scoped. Keep provider secrets out of these tables.

create extension if not exists pgcrypto;

create table if not exists public.mvo_departments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  slug text not null,
  name text not null,
  description text not null default '',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug),
  unique (owner_id, id)
);

create table if not exists public.mvo_agents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  department_id uuid,
  slug text not null,
  name text not null,
  role text not null,
  instructions text not null default '',
  provider text,
  provider_agent_ref text,
  autonomy_level text not null default 'supervised'
    check (autonomy_level in ('restricted','supervised','high')),
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug),
  unique (owner_id, id),
  constraint mvo_agents_department_owner_fk
    foreign key (owner_id, department_id)
    references public.mvo_departments(owner_id, id) on delete restrict
);

create table if not exists public.mvo_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  status text not null default 'active'
    check (status in ('draft','active','paused','completed','archived','cancelled')),
  priority text not null default 'normal'
    check (priority in ('low','normal','high','critical')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);

create table if not exists public.mvo_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  assigned_agent_id uuid,
  parent_task_id uuid,
  title text not null,
  description text not null default '',
  status text not null default 'queued'
    check (status in ('queued','ready','in_progress','blocked','review','awaiting_approval','completed','failed','cancelled')),
  priority text not null default 'normal'
    check (priority in ('low','normal','high','critical')),
  input_refs jsonb not null default '[]'::jsonb,
  output_refs jsonb not null default '[]'::jsonb,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 3 check (max_attempts between 0 and 10),
  due_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  failure_reason text,
  cancel_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, project_id) references public.mvo_projects(owner_id, id) on delete cascade,
  foreign key (owner_id, assigned_agent_id) references public.mvo_agents(owner_id, id) on delete restrict,
  foreign key (owner_id, parent_task_id) references public.mvo_tasks(owner_id, id) on delete cascade
);

create table if not exists public.mvo_task_dependencies (
  owner_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null,
  depends_on_task_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, task_id, depends_on_task_id),
  check (task_id <> depends_on_task_id),
  foreign key (owner_id, task_id) references public.mvo_tasks(owner_id, id) on delete cascade,
  foreign key (owner_id, depends_on_task_id) references public.mvo_tasks(owner_id, id) on delete cascade
);

create table if not exists public.mvo_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  parent_document_id uuid,
  title text not null,
  document_type text not null default 'working',
  version integer not null default 1 check (version > 0),
  is_original boolean not null default false,
  content text,
  storage_path text,
  checksum text,
  source_ref text,
  created_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, project_id) references public.mvo_projects(owner_id, id) on delete cascade,
  foreign key (owner_id, parent_document_id) references public.mvo_documents(owner_id, id) on delete restrict,
  check (content is not null or storage_path is not null)
);

create table if not exists public.mvo_knowledge (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  title text not null,
  content text not null,
  source_ref text,
  validation_status text not null default 'unverified'
    check (validation_status in ('unverified','verified','rejected','superseded')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, project_id) references public.mvo_projects(owner_id, id) on delete cascade
);

create table if not exists public.mvo_decisions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  title text not null,
  rationale text not null default '',
  decision text not null,
  decided_by text not null default 'owner',
  created_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, project_id) references public.mvo_projects(owner_id, id) on delete cascade
);

create table if not exists public.mvo_approvals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid,
  action_type text not null check (action_type in ('spend','publish','external_commitment','other_sensitive')),
  destination text not null default '',
  action_payload jsonb not null default '{}'::jsonb,
  amount numeric(14,2),
  currency char(3),
  consequences text not null default '',
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','cancelled','expired')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  decision_note text,
  unique (owner_id, id),
  foreign key (owner_id, task_id) references public.mvo_tasks(owner_id, id) on delete cascade,
  check ((amount is null and currency is null) or (amount >= 0 and currency is not null))
);

create table if not exists public.mvo_activity_log (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  actor_type text not null check (actor_type in ('owner','director','agent','system')),
  actor_ref text,
  event_type text not null,
  entity_type text,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.mvo_provider_connections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  display_name text not null,
  secret_reference text,
  config_public jsonb not null default '{}'::jsonb,
  status text not null default 'unconfigured'
    check (status in ('unconfigured','connected','error','disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, provider, display_name)
);

create index if not exists mvo_tasks_owner_status_idx on public.mvo_tasks(owner_id, status, priority);
create index if not exists mvo_tasks_project_idx on public.mvo_tasks(owner_id, project_id);
create index if not exists mvo_activity_owner_time_idx on public.mvo_activity_log(owner_id, created_at desc);
create index if not exists mvo_approvals_pending_idx on public.mvo_approvals(owner_id, status, requested_at);

-- Enable owner-only row-level security on every user data table.
do $$
declare t text;
begin
  foreach t in array array[
    'mvo_departments','mvo_agents','mvo_projects','mvo_tasks',
    'mvo_task_dependencies','mvo_documents','mvo_knowledge',
    'mvo_decisions','mvo_approvals','mvo_provider_connections'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format(
      'create policy owner_all on public.%I for all using (owner_id = auth.uid()) with check (owner_id = auth.uid())',
      t
    );
  end loop;
end $$;

-- Activity log is append-only for authenticated clients (no UPDATE or DELETE policy).
alter table public.mvo_activity_log enable row level security;
drop policy if exists owner_all on public.mvo_activity_log;
drop policy if exists owner_select on public.mvo_activity_log;
create policy owner_select on public.mvo_activity_log for select using (owner_id = auth.uid());
drop policy if exists owner_insert on public.mvo_activity_log;
create policy owner_insert on public.mvo_activity_log for insert with check (owner_id = auth.uid());

-- Originals are immutable through normal authenticated client operations.
create or replace function public.mvo_prevent_original_document_mutation()
returns trigger language plpgsql as $$
begin
  if old.is_original then
    raise exception 'Original source documents are immutable; create a new version instead';
  end if;
  return new;
end $$;

drop trigger if exists mvo_original_document_immutable on public.mvo_documents;
create trigger mvo_original_document_immutable
before update or delete on public.mvo_documents
for each row execute function public.mvo_prevent_original_document_mutation();


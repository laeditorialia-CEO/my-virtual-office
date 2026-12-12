-- Add SambaNova Cloud as a first-class model provider; keys remain owner-scoped in Supabase Vault.
alter table private.mvo_provider_credentials
  drop constraint if exists mvo_provider_credentials_provider_check;
alter table private.mvo_provider_credentials
  add constraint mvo_provider_credentials_provider_check
  check (provider in ('openai','gemini','groq','openrouter','sambanova'));

create or replace function public.save_mvo_provider_key(p_provider text, p_api_key text)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, private, vault
as $$
declare
  v_owner uuid := auth.uid();
  v_secret_id uuid;
  v_secret_name text;
begin
  if v_owner is null then raise exception 'Authentication required'; end if;
  if p_provider not in ('openai','gemini','groq','openrouter','sambanova') then raise exception 'Unsupported provider'; end if;
  if p_api_key is null or length(trim(p_api_key)) < 20 or length(p_api_key) > 512 then raise exception 'API key format is invalid'; end if;
  v_secret_name := 'mvo_provider_' || replace(v_owner::text, '-', '') || '_' || p_provider;
  select secret_id into v_secret_id from private.mvo_provider_credentials
    where owner_id=v_owner and provider=p_provider for update;
  if v_secret_id is null then
    v_secret_id := vault.create_secret(trim(p_api_key),v_secret_name,'My Virtual Office provider key; owner scoped');
    insert into private.mvo_provider_credentials(owner_id,provider,secret_id) values(v_owner,p_provider,v_secret_id);
  else
    perform vault.update_secret(v_secret_id,trim(p_api_key),v_secret_name,'My Virtual Office provider key; owner scoped');
    update private.mvo_provider_credentials set updated_at=now() where owner_id=v_owner and provider=p_provider;
  end if;
  return true;
end;
$$;
revoke all on function public.save_mvo_provider_key(text,text) from public, anon;
grant execute on function public.save_mvo_provider_key(text,text) to authenticated;

create or replace function public.configure_mvo_agent(
  p_agent_id uuid, p_provider text default 'gemini', p_model text default 'gemini-3.8-flash'
)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, private
as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Authentication required'; end if;
  if p_provider not in ('openai','gemini','groq','openrouter','sambanova') then raise exception 'Unsupported provider'; end if;
  if p_model is null or p_model !~ '^[A-Za-z0-9._:/-]{3,100}$' then raise exception 'Invalid model name'; end if;
  if not exists(select 1 from private.mvo_provider_credentials where owner_id=v_owner and provider=p_provider) then raise exception 'Provider credentials are missing'; end if;
  update public.agents set provider_key=p_provider,status='ready',
    configuration=jsonb_set(coalesce(configuration,'{}'::jsonb),'{model}',to_jsonb(p_model),true),updated_at=now()
    where id=p_agent_id and owner_id=v_owner and status in ('planned','ready','paused','error');
  if not found then raise exception 'Agent not found or cannot be configured'; end if;
  return true;
end;
$$;
revoke all on function public.configure_mvo_agent(uuid,text,text) from public, anon;
grant execute on function public.configure_mvo_agent(uuid,text,text) to authenticated;

create or replace function private.queue_mvo_agent_task(p_task_id uuid,p_agent_id uuid)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_owner uuid := auth.uid();
  v_task public.tasks%rowtype;
  v_agent public.agents%rowtype;
  v_job_id uuid;
begin
  if v_owner is null then raise exception 'Authentication required'; end if;
  select * into v_task from public.tasks where id=p_task_id and owner_id=v_owner for update;
  if not found then raise exception 'Task not found'; end if;
  select * into v_agent from public.agents where id=p_agent_id and owner_id=v_owner for update;
  if not found then raise exception 'Agent not found'; end if;
  select id into v_job_id from public.agent_jobs
    where owner_id=v_owner and task_id=p_task_id and agent_id=p_agent_id and job_type='agent.execute'
      and status in ('queued','running') order by created_at desc limit 1;
  if v_job_id is not null then return v_job_id; end if;
  if v_agent.status <> 'ready' or v_agent.provider_key not in ('openai','gemini','groq','openrouter','sambanova') then raise exception 'Agent is not configured and ready'; end if;
  if v_agent.department_id <> v_task.department_id then raise exception 'Agent department does not match task department'; end if;
  if not exists(select 1 from private.mvo_provider_credentials where owner_id=v_owner and provider=v_agent.provider_key) then raise exception 'Provider credentials are missing'; end if;
  if v_task.status in ('done','cancelled') then raise exception 'Task is already closed'; end if;
  insert into public.agent_jobs(owner_id,task_id,agent_id,job_type,payload,priority,idempotency_key)
    values(v_owner,p_task_id,p_agent_id,'agent.execute',jsonb_build_object('task_id',p_task_id),
      case when v_task.priority='urgent' then 100 when v_task.priority='high' then 50 else 10 end,
      'agent.execute:'||p_task_id::text||':'||p_agent_id::text||':'||gen_random_uuid()::text)
    returning id into v_job_id;
  update public.tasks set agent_id=p_agent_id,status='in_progress' where id=p_task_id and owner_id=v_owner;
  update public.agents set status='working' where id=p_agent_id and owner_id=v_owner;
  insert into public.activity_logs(owner_id,actor_type,actor_id,action,entity_type,entity_id,details)
    values(v_owner,'user',v_owner::text,'agent_job_queued','task',p_task_id::text,jsonb_build_object('job_id',v_job_id,'agent_id',p_agent_id));
  return v_job_id;
end;
$$;

-- Keep the employee status truthful: assigned work is queued, not working.
-- The Edge Function changes queued -> working only after it claims a job.

create or replace function private.enqueue_due_mvo_social_tasks()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_task record;
  v_agent record;
  v_job_id uuid;
  v_count integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('mvo-social-task-scheduler-v1'));

  for v_task in
    select t.*
    from public.tasks t
    where t.department_id = 'redes-comunidad'
      and t.due_at is not null
      and t.due_at <= now()
      and t.status in ('todo', 'backlog', 'in_progress')
      and not exists (
        select 1 from public.agent_jobs j
        where j.owner_id = t.owner_id and j.task_id = t.id
      )
    order by t.due_at asc, t.created_at asc
    for update skip locked
  loop
    select a.id, a.owner_id, a.provider_key
      into v_agent
    from public.agents a
    where a.owner_id = v_task.owner_id
      and a.department_id = v_task.department_id
      and a.status = 'ready'
      and a.provider_key in ('openai','gemini')
      and (v_task.agent_id is null or a.id = v_task.agent_id)
      and exists (
        select 1 from private.mvo_provider_credentials c
        where c.owner_id = a.owner_id and c.provider = a.provider_key
      )
    order by case when a.id = v_task.agent_id then 0 else 1 end, a.created_at
    limit 1
    for update skip locked;

    if not found then continue; end if;

    insert into public.agent_jobs(
      owner_id, task_id, agent_id, job_type, payload, priority, idempotency_key
    )
    values (
      v_task.owner_id, v_task.id, v_agent.id, 'agent.execute',
      jsonb_build_object('task_id', v_task.id, 'scheduled_by', 'mvo-social-task-scheduler'),
      case when v_task.priority = 'urgent' then 100 when v_task.priority = 'high' then 50 else 10 end,
      'mvo-social-scheduled:' || v_task.id::text
    )
    on conflict (owner_id, idempotency_key) where idempotency_key is not null
    do nothing
    returning id into v_job_id;

    if v_job_id is not null then
      update public.tasks
      set agent_id = v_agent.id, status = 'in_progress', updated_at = now()
      where id = v_task.id and owner_id = v_task.owner_id;

      update public.agents
      set status = 'queued'
      where id = v_agent.id and owner_id = v_task.owner_id;

      insert into public.activity_logs(
        owner_id, actor_type, actor_id, action, entity_type, entity_id, details
      )
      values (
        v_task.owner_id, 'system', 'mvo-social-task-scheduler',
        'social_task_auto_queued', 'task', v_task.id::text,
        jsonb_build_object('job_id', v_job_id, 'agent_id', v_agent.id, 'due_at', v_task.due_at)
      );
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

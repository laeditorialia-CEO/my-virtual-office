-- Automatic KDP book-project handoff to Instagram Growth Strategist.
-- Internal draft generation only; no external publishing or messaging.

create or replace function public.enqueue_kdp_instagram_handoff()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_agent_id uuid;
  v_task_id uuid;
  v_description text;
  v_idempotency_key text;
begin
  if lower(coalesce(new.project_type, '')) <> 'book' then
    return new;
  end if;

  if auth.uid() is not null and auth.uid() <> new.owner_id then
    raise exception 'Project owner mismatch for KDP handoff';
  end if;

  v_idempotency_key := 'kdp-instagram-handoff:' || new.id::text;

  if exists (
    select 1 from public.agent_jobs
    where owner_id = new.owner_id and idempotency_key = v_idempotency_key
  ) then
    return new;
  end if;

  select id into v_agent_id
  from public.agents
  where owner_id = new.owner_id
    and department_id = 'redes-comunidad'
    and name = 'Director de crecimiento Instagram'
    and status in ('ready', 'working')
  order by created_at
  limit 1;

  if v_agent_id is null then
    return new;
  end if;

  v_description :=
    'RECEPCIÓN AUTOMÁTICA DE PROYECTO EDITORIAL KDP INFANTIL' || E'\n\n' ||
    'Proyecto: ' || coalesce(new.name, 'Sin título') || E'\n' ||
    'Tipo: ' || coalesce(new.project_type, 'book') || E'\n' ||
    'Descripción editorial: ' || coalesce(new.description, 'Pendiente de completar') || E'\n' ||
    'Metadatos y materiales disponibles: ' || coalesce(new.metadata::text, '{}') || E'\n\n' ||
    'MISIÓN: prepara el plan de promoción orgánica para Instagram de este libro. Analiza público infantil y decisores adultos (familias, docentes y compradores), propuesta diferencial, posicionamiento, ideas de Reels/carruseles/Stories, copies, CTA, calendario, oportunidades de descubrimiento y métricas de evaluación. Utiliza únicamente datos y materiales disponibles; señala lo que falte. No inventes enlaces de Amazon ni afirmes que el libro está publicado si no consta. Prepara entregables internos listos para revisión. PROHIBIDO publicar, programar, responder públicamente, enviar mensajes o ejecutar acciones externas. Toda publicación requiere aprobación explícita del director general.';

  insert into public.tasks (
    owner_id, project_id, department_id, agent_id, title, description, status, priority
  ) values (
    new.owner_id, new.id, 'redes-comunidad', v_agent_id,
    ('Preparar campaña Instagram KDP: ' || coalesce(new.name, 'Nuevo libro'))::text,
    v_description, 'todo', 'high'
  ) returning id into v_task_id;

  insert into public.agent_jobs (
    owner_id, task_id, agent_id, job_type, payload, status, priority, idempotency_key
  ) values (
    new.owner_id, v_task_id, v_agent_id, 'agent.execute',
    jsonb_build_object('task_id', v_task_id), 'queued', 10, v_idempotency_key
  );

  insert into public.activity_logs (
    owner_id, actor_type, actor_id, action, entity_type, entity_id, details
  ) values (
    new.owner_id, 'system', 'kdp-instagram-handoff',
    'kdp_project_forwarded_to_instagram', 'project', new.id::text,
    jsonb_build_object('task_id', v_task_id, 'agent_id', v_agent_id, 'publication_executed', false)
  );

  return new;
end;
$$;

revoke all on function public.enqueue_kdp_instagram_handoff() from public, anon, authenticated;

drop trigger if exists projects_kdp_instagram_handoff on public.projects;
create trigger projects_kdp_instagram_handoff
after insert on public.projects
for each row
execute function public.enqueue_kdp_instagram_handoff();

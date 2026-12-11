-- Continuous Instagram social-agent task handoff and durable retry alerts.
-- Publication, public replies, DMs, likes, follows and external spend remain locked.

create or replace function private.continue_mvo_social_agent_task()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_agent record;
  v_completed integer;
  v_title text;
  v_description text;
begin
  if new.status <> 'done' or old.status = 'done'
     or new.department_id <> 'redes-comunidad'
     or new.agent_id is null then
    return new;
  end if;

  select a.id, a.owner_id, a.name, a.department_id, a.status
    into v_agent
  from public.agents a
  where a.id = new.agent_id
    and a.owner_id = new.owner_id
    and a.department_id = 'redes-comunidad'
    and a.status in ('ready','working')
  for update;

  if not found then
    return new;
  end if;

  if exists (
    select 1 from public.tasks t
    where t.owner_id = new.owner_id
      and t.agent_id = v_agent.id
      and t.status in ('todo','backlog','in_progress','review')
  ) or exists (
    select 1 from public.agent_jobs j
    where j.owner_id = new.owner_id
      and j.agent_id = v_agent.id
      and j.status in ('queued','running')
  ) then
    return new;
  end if;

  select count(*)::integer into v_completed
  from public.tasks t
  where t.owner_id = new.owner_id
    and t.agent_id = v_agent.id
    and t.status = 'done';

  if v_agent.name = 'Director de crecimiento Instagram' then
    case (v_completed % 4)
      when 0 then
        v_title := 'Ciclo continuo: análisis de métricas y rendimiento Instagram';
        v_description := 'Analiza los datos actuales verificables de Metricool disponibles en esta ejecución para @lapandillademedianoche. Evalúa alcance, audiencia, retención y rendimiento de publicaciones solo si los campos están disponibles. Compara con informes anteriores almacenados en los entregables, identifica cambios y separa hechos, hipótesis y datos ausentes. No inventes métricas ni afirmes haber accedido a Instagram directamente. Entrega conclusiones, fuentes, limitaciones y próxima acción interna.';
      when 1 then
        v_title := 'Ciclo continuo: investigación competitiva y oportunidades de crecimiento';
        v_description := 'Realiza análisis estratégico interno para @lapandillademedianoche. Utiliza únicamente fuentes y evidencias realmente disponibles en el contexto de esta ejecución o en los entregables previos. No afirmes haber navegado ni consultado perfiles externos si no hay evidencia. Identifica hipótesis competitivas, oportunidades de audiencia, riesgos y datos que sería necesario obtener. Prioriza crecimiento orgánico entre no seguidores y explica el fundamento de cada propuesta.';
      when 2 then
        v_title := 'Ciclo continuo: diseño y evaluación de experimentos de crecimiento';
        v_description := 'Diseña experimentos internos medibles para mejorar el alcance orgánico cualificado de @lapandillademedianoche. Parte de métricas verificadas y aprendizajes previos; define hipótesis, variable, indicador, periodo, criterio de éxito y riesgos. No publiques, programes, edites contenido ni ejecutes acciones externas. No presentes experimentos planificados como ejecutados.';
      else
        v_title := 'Ciclo continuo: actualización del playbook de crecimiento';
        v_description := 'Revisa los entregables y registros previos del Director de Crecimiento. Extrae aprendizajes confirmados, descarta hipótesis no verificadas, detecta errores repetidos y actualiza un plan priorizado para el siguiente ciclo. Distingue trabajo ejecutado, intentado, planificado y no disponible. Usa únicamente evidencia verificable y no publiques ni realices acciones externas.';
    end case;
  else
    case (v_completed % 4)
      when 0 then
        v_title := 'Ciclo continuo: supervisión de señales de comunidad';
        v_description := 'Supervisa las señales de comunidad realmente disponibles para @lapandillademedianoche. Analiza únicamente métricas agregadas actuales de Metricool o comentarios/menciones/exportaciones proporcionados y accesibles en esta ejecución. No afirmes haber leído la bandeja de entrada ni comentarios si no existe acceso verificable. Clasifica señales, preguntas frecuentes, sentimiento y asuntos sensibles; indica los datos ausentes.';
      when 1 then
        v_title := 'Ciclo continuo: análisis de interacciones y necesidades de audiencia';
        v_description := 'Analiza interacciones y necesidades de audiencia usando solo datos verificables disponibles en esta ejecución. Si solo existen métricas agregadas, limita las conclusiones a esas métricas. Si hay comentarios/exportaciones accesibles, clasifica temas, preguntas, spam y casos sensibles. No inventes conversaciones ni afirmes acciones públicas realizadas.';
      when 2 then
        v_title := 'Ciclo continuo: preparación de respuestas internas y acciones de comunidad';
        v_description := 'A partir de comentarios o mensajes realmente disponibles en los datos de esta ejecución, prepara sugerencias internas de respuesta contextual y acciones de seguimiento. Si no hay texto de interacciones disponible, documenta esa limitación y prepara únicamente un protocolo de respuesta basado en preguntas frecuentes ya verificadas. No envíes mensajes ni publiques respuestas; toda respuesta pública queda pendiente de aprobación expresa.';
      else
        v_title := 'Ciclo continuo: control de calidad y protocolo de comunidad';
        v_description := 'Audita el protocolo de comunidad de @lapandillademedianoche, revisa incidencias y aprendizajes anteriores, detecta lagunas de supervisión y propone mejoras internas. Comprueba materiales terminados recibidos sin alterarlos. No crees ni edites publicaciones, no respondas públicamente, no envíes DMs, no des likes ni sigas cuentas.';
    end case;
  end if;

  insert into public.tasks(
    owner_id, project_id, department_id, agent_id, title, description,
    status, priority, due_at
  ) values (
    new.owner_id, new.project_id, 'redes-comunidad', v_agent.id, v_title,
    v_description || E'\n\nREGLAS FIJAS: trabajo exclusivamente interno y sin gasto. No publicar, programar, responder públicamente, enviar mensajes, dar likes, seguir cuentas ni modificar activos. Las publicaciones y respuestas públicas permanecen bloqueadas hasta aprobación expresa del propietario para el elemento exacto.',
    'todo', 'high', now()
  );

  insert into public.activity_logs(
    owner_id, actor_type, actor_id, action, entity_type, entity_id, details
  ) values (
    new.owner_id, 'system', 'mvo-continuity-engine',
    'social_agent_next_task_created', 'agent', v_agent.id::text,
    jsonb_build_object('completed_task_id', new.id, 'next_task_title', v_title, 'cycle', v_completed + 1)
  );

  return new;
end;
$$;

revoke all on function private.continue_mvo_social_agent_task() from public, anon, authenticated;

drop trigger if exists mvo_social_agent_continuity on public.tasks;
create trigger mvo_social_agent_continuity
after update of status on public.tasks
for each row
when (old.status is distinct from new.status and new.status = 'done')
execute function private.continue_mvo_social_agent_task();

create or replace function private.log_mvo_agent_job_alert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
begin
  if old.status is distinct from new.status and new.last_error is not null then
    if new.status = 'queued' then
      insert into public.activity_logs(
        owner_id, actor_type, actor_id, action, entity_type, entity_id, details
      ) values (
        new.owner_id, 'system', 'mvo-retry-monitor',
        'agent_job_retry_scheduled', 'agent_job', new.id::text,
        jsonb_build_object(
          'agent_id', new.agent_id, 'task_id', new.task_id,
          'attempts', new.attempts, 'max_attempts', new.max_attempts,
          'next_run_at', new.run_at, 'error', left(new.last_error, 1500),
          'severity', 'warning'
        )
      );
    elsif new.status = 'failed' then
      insert into public.activity_logs(
        owner_id, actor_type, actor_id, action, entity_type, entity_id, details
      ) values (
        new.owner_id, 'system', 'mvo-retry-monitor',
        'agent_job_terminal_failure_alert', 'agent_job', new.id::text,
        jsonb_build_object(
          'agent_id', new.agent_id, 'task_id', new.task_id,
          'attempts', new.attempts, 'max_attempts', new.max_attempts,
          'error', left(new.last_error, 1500), 'severity', 'critical',
          'requires_owner_attention', true
        )
      );
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.log_mvo_agent_job_alert() from public, anon, authenticated;

drop trigger if exists mvo_agent_job_retry_alert on public.agent_jobs;
create trigger mvo_agent_job_retry_alert
after update of status on public.agent_jobs
for each row
when (old.status is distinct from new.status)
execute function private.log_mvo_agent_job_alert();

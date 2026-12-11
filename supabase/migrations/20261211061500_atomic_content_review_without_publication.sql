create or replace function public.resolve_mvo_content_review(
  p_approval_id uuid, p_owner_id uuid, p_decision text, p_note text default null
)
returns jsonb language plpgsql security invoker
set search_path = pg_catalog, public
as $$
declare
  v_approval public.approvals%rowtype;
  v_deliverable public.deliverables%rowtype;
  v_task public.tasks%rowtype;
  v_channel text;
  v_decided_at timestamptz := now();
  v_decision_note text;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'La decisión debe ser approved o rejected.' using errcode = '22023';
  end if;
  select * into v_approval from public.approvals
  where id = p_approval_id and owner_id = p_owner_id for update;
  if not found then raise exception 'La solicitud no existe o no pertenece a esta cuenta.' using errcode = 'P0002'; end if;
  if v_approval.status <> 'pending' then raise exception 'La solicitud ya fue resuelta.' using errcode = '40001'; end if;
  if v_approval.category <> 'publication' then raise exception 'La solicitud no corresponde a una revisión de contenido.' using errcode = '22023'; end if;
  if coalesce(v_approval.payload->>'deliverable_id', '') !~* '^[0-9a-f-]{36}$' then
    raise exception 'La solicitud no está vinculada a un entregable válido.' using errcode = '22023';
  end if;
  select * into v_deliverable from public.deliverables
  where id = (v_approval.payload->>'deliverable_id')::uuid and owner_id = p_owner_id for update;
  if not found then raise exception 'No se encuentra el contenido asociado a la solicitud.' using errcode = 'P0002'; end if;
  if v_deliverable.status in ('published', 'archived') then
    raise exception 'El contenido ya está publicado o archivado y no admite esta revisión.' using errcode = '40001';
  end if;
  select * into v_task from public.tasks where id = v_deliverable.task_id and owner_id = p_owner_id;
  if not found then raise exception 'No se encuentra la tarea asociada al contenido.' using errcode = 'P0002'; end if;
  v_channel := case when v_task.department_id = 'amazon-kdp' then 'amazon_kdp' else 'instagram' end;
  if v_task.department_id not in ('redes-comunidad', 'amazon-kdp')
     or coalesce(v_approval.payload->>'channel', '') <> v_channel then
    raise exception 'El departamento o canal no coincide con la solicitud.' using errcode = '22023';
  end if;
  v_decision_note := case when p_decision = 'approved'
    then 'Revisión aprobada para esta versión concreta. No se ha publicado ni programado.'
    else 'Revisión rechazada. No se ha publicado ni programado.' end;
  if nullif(trim(coalesce(p_note, '')), '') is not null then
    v_decision_note := v_decision_note || ' Nota: ' || left(p_note, 1000);
  end if;
  if p_decision = 'approved' then
    update public.deliverables set status = 'approved', updated_at = v_decided_at
    where id = v_deliverable.id and owner_id = p_owner_id and status in ('draft', 'in_review');
    if not found then raise exception 'El entregable cambió de estado y ya no se puede aprobar. La solicitud sigue pendiente.' using errcode = '40001'; end if;
  end if;
  update public.approvals set status = p_decision, decided_at = v_decided_at,
    decision_note = v_decision_note, updated_at = v_decided_at
  where id = p_approval_id and owner_id = p_owner_id and status = 'pending';
  if not found then raise exception 'La solicitud ya fue resuelta en otra sesión. No se ha guardado ningún cambio.' using errcode = '40001'; end if;
  insert into public.activity_logs(owner_id,actor_type,actor_id,action,entity_type,entity_id,details)
  values(p_owner_id,'user',p_owner_id::text,
    case when p_decision='approved' then 'content_review_approved' else 'content_review_rejected' end,
    'approval',p_approval_id::text,
    jsonb_build_object('deliverable_id',v_deliverable.id,'publication_executed',false,'scheduled',false));
  return jsonb_build_object('ok',true,'approval_id',p_approval_id,'status',p_decision,
    'deliverable_id',v_deliverable.id,'published',false,'scheduled',false,
    'message',case when p_decision='approved'
      then 'Revisión aprobada. No se ha publicado ni programado nada.'
      else 'Revisión rechazada. No se ha publicado ni programado nada.' end);
end;
$$;
revoke all on function public.resolve_mvo_content_review(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.resolve_mvo_content_review(uuid,uuid,text,text) to service_role;

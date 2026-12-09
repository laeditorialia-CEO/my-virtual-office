-- Keep queue attempt numbers monotonic even if the job counter is stale.
-- This prevents duplicate-key failures in agent_job_attempts when a job is retried.
CREATE OR REPLACE FUNCTION public.claim_next_agent_job(
  p_worker_id text,
  p_lease_seconds integer DEFAULT 300
)
RETURNS SETOF public.agent_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_job public.agent_jobs%rowtype;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Only a trusted worker may claim jobs';
  END IF;

  IF p_worker_id IS NULL OR length(trim(p_worker_id)) = 0 OR length(p_worker_id) > 160 THEN
    RAISE EXCEPTION 'A valid worker identifier is required';
  END IF;

  WITH exhausted AS (
    UPDATE public.agent_jobs
    SET status = 'failed',
        locked_at = NULL,
        locked_by = NULL,
        lease_expires_at = NULL,
        last_error = coalesce(last_error, 'Lease expired after maximum attempts')
    WHERE status = 'running'
      AND lease_expires_at <= now()
      AND attempts >= max_attempts
    RETURNING id
  )
  UPDATE public.agent_job_attempts
  SET status = 'failed',
      finished_at = now(),
      error = coalesce(error, 'Worker lease expired after maximum attempts')
  WHERE job_id IN (SELECT id FROM exhausted)
    AND status = 'running';

  WITH candidate AS (
    SELECT j.id,
           greatest(
             j.attempts,
             coalesce((
               SELECT max(a.attempt_number)
               FROM public.agent_job_attempts a
               WHERE a.job_id = j.id
             ), 0)
           ) + 1 AS next_attempt
    FROM public.agent_jobs j
    WHERE (j.status = 'queued' AND j.run_at <= now())
       OR (j.status = 'running' AND j.lease_expires_at <= now() AND j.attempts < j.max_attempts)
    ORDER BY j.priority DESC, j.run_at ASC, j.created_at ASC
    FOR UPDATE OF j SKIP LOCKED
    LIMIT 1
  )
  UPDATE public.agent_jobs j
  SET status = 'running',
      attempts = candidate.next_attempt,
      locked_at = now(),
      locked_by = p_worker_id,
      lease_expires_at = now() + make_interval(
        secs => least(greatest(coalesce(p_lease_seconds, 300), 30), 3600)
      )
  FROM candidate
  WHERE j.id = candidate.id
  RETURNING j.* INTO v_job;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.agent_job_attempts
  SET status = 'failed',
      finished_at = now(),
      error = coalesce(error, 'Worker lease expired')
  WHERE job_id = v_job.id
    AND status = 'running';

  INSERT INTO public.agent_job_attempts (
    job_id, owner_id, attempt_number, worker_id, status
  ) VALUES (
    v_job.id, v_job.owner_id, v_job.attempts, p_worker_id, 'running'
  );

  RETURN NEXT v_job;
  RETURN;
END;
$function$;

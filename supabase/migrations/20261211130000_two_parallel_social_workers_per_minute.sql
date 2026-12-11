-- Two parallel worker invocations per minute allow the Director and
-- Community Manager to execute independently. claim_next_agent_job uses
-- FOR UPDATE SKIP LOCKED, so each invocation receives a distinct job.

select cron.alter_job(1, command := $worker$
with request_data as (
  select extract(epoch from clock_timestamp())::bigint as ts,
         gen_random_uuid()::text as nonce
  from generate_series(1, 2)
)
select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'mvo_project_url') || '/functions/v1/mvo-job-runner',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'mvo_publishable_key')
  ),
  body := jsonb_build_object(
    'timestamp', request_data.ts,
    'nonce', request_data.nonce,
    'signature', encode(
      extensions.hmac(
        convert_to(request_data.ts::text || '.' || request_data.nonce, 'UTF8'),
        convert_to((select decrypted_secret from vault.decrypted_secrets where name = 'mvo_worker_hmac'), 'UTF8'),
        'sha256'
      ),
      'hex'
    )
  ),
  timeout_milliseconds := 120000
) as request_id
from request_data
where exists (
  select 1 from public.agent_jobs
  where (status = 'queued' and run_at <= now())
     or (status = 'running' and lease_expires_at <= now() and attempts < max_attempts)
);
$worker$);

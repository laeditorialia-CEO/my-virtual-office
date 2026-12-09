-- Secure scheduler for the My Virtual Office Edge worker.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

create extension if not exists pg_net with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to postgres, service_role;

create table if not exists private.mvo_worker_nonces (
  nonce text primary key,
  created_at timestamptz not null default now()
);
revoke all on private.mvo_worker_nonces from public, anon, authenticated, service_role;

create or replace function public.verify_mvo_worker_request(
  p_timestamp bigint,
  p_nonce text,
  p_signature text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions, vault
as $$
declare
  v_secret text;
  v_expected text;
  v_inserted integer;
begin
  if p_timestamp is null
     or abs(extract(epoch from clock_timestamp())::bigint - p_timestamp) > 180
     or p_nonce is null
     or p_nonce !~* '^[0-9a-f-]{36}$'
     or p_signature is null
     or p_signature !~* '^[0-9a-f]{64}$' then
    return false;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'mvo_worker_hmac'
  limit 1;

  if v_secret is null then
    return false;
  end if;

  v_expected := encode(
    extensions.hmac(
      convert_to(p_timestamp::text || '.' || p_nonce, 'UTF8'),
      convert_to(v_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );

  if v_expected <> lower(p_signature) then
    return false;
  end if;

  delete from private.mvo_worker_nonces
  where created_at < clock_timestamp() - interval '10 minutes';

  insert into private.mvo_worker_nonces(nonce)
  values (p_nonce)
  on conflict do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted = 1;
end;
$$;

revoke all on function public.verify_mvo_worker_request(bigint, text, text) from public, anon, authenticated;
grant execute on function public.verify_mvo_worker_request(bigint, text, text) to service_role;

select vault.create_secret('https://bqmpwkqkvtdjtloqdiub.supabase.co', 'mvo_project_url');
select vault.create_secret('sb_publishable_mnmKrvnCV6OZQ5XD9gpxXw_6JXYMV0M', 'mvo_publishable_key');
select vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'mvo_worker_hmac');

select cron.unschedule(jobid)
from cron.job
where jobname = 'mvo-worker-every-minute';

select cron.schedule(
  'mvo-worker-every-minute',
  '* * * * *',
  $job$
    with request_data as (
      select
        extract(epoch from clock_timestamp())::bigint as ts,
        gen_random_uuid()::text as nonce
    )
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'mvo_project_url')
             || '/functions/v1/mvo-job-runner',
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
      )
    )
    from request_data
    where exists (
      select 1
      from public.agent_jobs
      where (status = 'queued' and run_at <= now())
         or (status = 'running' and lease_expires_at <= now() and attempts < max_attempts)
    );
  $job$
);

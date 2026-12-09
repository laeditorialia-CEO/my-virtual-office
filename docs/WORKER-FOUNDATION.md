# Trusted worker foundation

This is a server-side worker scaffold for the durable Supabase queue. It is intentionally **disabled by default** and is not deployed or running. A separate non-root container is built from `worker/Dockerfile` and published as `ghcr.io/laeditorialia-ceo/my-virtual-office-worker:latest` after a successful push to `main`.

## Supported safe job types

- `office.healthcheck`: returns a small health result.
- `office.echo`: returns the supplied JSON payload for transport testing.

No model provider, filesystem, email, publishing, payment, or external-action integration is enabled. Unknown job types are rejected and returned as failed attempts; do not enqueue production jobs for this worker until a reviewed handler exists.

## Configuration

Copy `.env.example` into the server's secret/configuration manager and set:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server secret only; never in browser, GitHub Pages, commits, or chat)
- `WORKER_ID`
- `WORKER_ENABLED=true` only after the Supabase migrations and RLS checks are complete.

The worker polls one job at a time, claims a bounded lease, and finalizes only with its own worker ID. The database enforces retry limits and backoff. The worker does not approve publication, spending, or external commitments.

## Container deployment

After the worker image has been published, deploy it as a separate always-restart container on a trusted host. Inject the three private settings through the host's secret manager; do not put the service-role key in a committed Compose file or frontend config.

Example (replace the URL and provide the secret through your host's secure environment injection):

```sh
docker run -d --name mvo-worker \
  --restart unless-stopped \
  -e WORKER_ENABLED=false \
  -e SUPABASE_URL=https://YOUR-PROJECT.supabase.co \
  -e SUPABASE_SERVICE_ROLE_KEY \
  -e WORKER_ID=mvo-worker-1 \
  ghcr.io/laeditorialia-ceo/my-virtual-office-worker:latest
```

Keep it disabled until the activation blockers below are completed. Then change `WORKER_ENABLED=true` through the host's secret/configuration manager and recreate the container. The image being published does not mean the worker is deployed or running.

## Local checks

Run:

```sh
node --test tests/worker.test.mjs tests/backend-adapter.test.mjs tests/supabase-migration.test.mjs tests/agent-job-queue-migration.test.mjs
```

## Activation blockers

1. Provision the owner's Supabase project.
2. Apply migrations `202612090001`, `202612090002`, then `202612090003` in order.
3. Verify profile creation and row-level isolation with two test accounts.
4. Verify browser users cannot claim or finish jobs.
5. Deploy this worker to a trusted server/container platform and inject the service-role key through that platform's secret manager.
6. Keep `WORKER_ENABLED=false` until the checks above pass.

This scaffold is not a 24/7 service until a host is configured and a running instance is observed.

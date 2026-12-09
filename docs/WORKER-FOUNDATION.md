# My Virtual Office — worker and scheduler

The Supabase project now has a live serverless queue runner. This is separate from the Docker worker image, which is built and published but is not deployed as a container.

## Active serverless execution path

- Edge Function: `mvo-job-runner` (active, version 1).
- Schedule: `pg_cron` job `mvo-worker-every-minute`, once per minute.
- Idle behavior: the scheduled SQL checks the durable queue first and sends no HTTP request when there is no due job.
- Transport: `pg_net`.
- Secrets: the project URL, publishable API key, and a randomly generated HMAC key are stored in Supabase Vault. The HMAC key is never sent to the Edge Function; only a timestamp, one-time nonce, and signature are sent.
- Replay protection: the Edge Function validates the HMAC through a service-role-only RPC; accepted nonces are stored in a private schema and cannot be reused.
- Queue safety: the existing claim/finish RPCs allow only the trusted service role to claim and complete jobs. Leases and retry limits remain enforced in Postgres.

## Supported job types at this stage

- `office.healthcheck`: returns worker health metadata.
- `office.echo`: echoes a JSON payload for transport testing.

Unknown job types are rejected and recorded as failed attempts. No model provider, filesystem, email, publishing, payment, or external-action integration is enabled yet. The 18 department agents remain planned roles, not autonomous AI agents.

## Verification performed

- The Edge Function deployed successfully and reports ACTIVE.
- `pg_cron`, `pg_net`, Vault, and pgcrypto are installed. `pg_net` is installed in the non-exposed `extensions` schema.
- The recurring cron job is active and a scheduled run completed successfully.
- A real `office.healthcheck` job was inserted, claimed, processed, and finalized as `succeeded` in one attempt.
- The security advisor no longer reports the pg_net extension in the public schema.

## Docker worker image

The separate non-root image is published as:

`ghcr.io/laeditorialia-ceo/my-virtual-office-worker:latest`

It is a standalone alternative for a future always-on host. Publishing the image does not mean a container is running. It still requires a host and server-side secret injection.

## Remaining activation work

1. Implement reviewed handlers for actual editorial, research, design, marketing, and operations workflows.
2. Connect selected AI providers using server-side secrets and per-agent permissions/budgets.
3. Add approval gates for publishing, spending, and external commitments.
4. Verify account isolation with a second test user before opening any multi-user access.
5. Enable Supabase leaked-password protection in Authentication > Security; the current security advisor still flags it as disabled.

Never put a service-role or secret API key in GitHub Pages, browser storage, public commits, or chat.

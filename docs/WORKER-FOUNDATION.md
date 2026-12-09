# My Virtual Office — worker and scheduler

## Live execution path

- Supabase Edge Function: `mvo-job-runner`.
- Scheduler: `pg_cron` once per minute; it sends a signed request only when due jobs exist.
- Transport: `pg_net` in the non-exposed `extensions` schema.
- HMAC signing secret and project settings are stored in Supabase Vault.
- Requests use timestamps, one-time nonces, and a service-role-only verification RPC.
- Queue claiming, leases, retries, and finalization remain controlled by trusted Postgres RPCs.

## First real agent workflow

The `agent.execute` job type:
1. Validates that task, agent, and job belong to the same owner.
2. Retrieves the owner's selected provider credential from Vault through a service-role-only RPC. Gemini is the recommended zero-cost option on its free tier; OpenAI remains optional and may incur charges.
3. Calls the configured Gemini `generateContent` or OpenAI chat-completions model with task title and description.
4. Saves the response as a `draft` deliverable.
5. Moves the task to `review`, returns the agent to `ready`, and records an activity event.

The worker never publishes content or takes external actions. Unknown job types are rejected. Failed attempts use the queue retry policy; after the final attempt, the agent is marked `error` and the task `blocked`.

## Provider credential security

- The browser adapter sends the API key only to the authenticated Supabase RPC over HTTPS.
- `save_mvo_provider_key` stores or updates the secret in Supabase Vault and keeps only the Vault secret ID in a private owner-scoped table.
- `get_mvo_provider_key` is executable only by `service_role`.
- The key is not written to localStorage, GitHub, or the frontend bundle.
- Supported providers: Gemini and OpenAI. Recommended free-tier model: `gemini-3.8-flash` (subject to Google's free-tier quotas and model availability). OpenAI is optional and can incur charges.
- Gemini free-tier prompts may be used by Google to improve its products. Do not send confidential or sensitive material through that tier. Never enable paid billing for this zero-cost setup.

## User activation steps

1. Open the **Conexión** tab in the office.
2. Paste an OpenAI API key in the provider section and save it.
3. Select an agent and activate it.
4. Create a task in the matching department and choose **Enviar a [agent]**.
5. Review the generated draft in Supabase deliverables before using or publishing it.

## Verification and limitations

- The scheduled worker and health/echo test jobs have been verified.
- The provider workflow supports Gemini and OpenAI. The Instagram growth agent is configured to use Gemini but is paused until the owner saves a free-tier Gemini API key in the office and activates it. No paid OpenAI call is needed for this agent.
- The 18 department entries are roles, not 18 separately configured agents.
- Docker image publication does not mean a container is running; the serverless Edge Function is the active runner.
- Supabase leaked-password protection remains flagged as disabled in the security advisor. Enable it in Authentication > Security.

Never place service-role credentials or provider API keys in GitHub Pages, browser storage, public commits, or chat.

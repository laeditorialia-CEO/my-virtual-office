# Backend foundation: Supabase

This repository contains three ordered migrations:
- `supabase/migrations/202612090001_initial_office_schema.sql`: schema, RLS and approval protections.
- `supabase/migrations/202612090002_auth_profile_trigger.sql`: automatic profile creation for new Auth users.
- `supabase/migrations/202612090003_agent_job_queue.sql`: leased job queue, attempt history, bounded retries and server-only claim/finish functions.

## What the schema establishes

- Auth-linked user profiles.
- The ten editorial departments.
- User-owned projects, agents, tasks and deliverables.
- A human approval queue for expenses, publications and external commitments.
- An activity log that clients can read but cannot write.
- Row Level Security (RLS) on all tables.
- Ownership-aware foreign keys so a task cannot reference another user's project or agent.
- Browser users can create approval requests only in the pending state and read their queue; they cannot update or delete requests or approve/reject them. A database guard requires decisions to be made by a trusted server using the Supabase service role.

The schema contains no credentials, API keys or service-role secrets.

## Activation sequence

1. Create a Supabase project under the owner's account.
2. In Supabase, open **SQL Editor** and run both migration files in filename order.
3. Enable email authentication and create the owner account.
4. Verify that the profile row is created automatically and its `id` matches the Auth UUID.
5. Verify RLS with two separate test users: each user must see only their own projects, agents, tasks, deliverables, approvals and logs.
6. Verify that an authenticated browser session can create a pending approval but cannot insert one as approved, update its decision fields, or delete it.
7. Only after these checks, connect the frontend through the public anon/publishable key. Keep the service-role key exclusively in a trusted server environment variable.

## Deliberate non-actions

- This migration has been committed to the repository; it has **not** been run against a live Supabase project.
- No Supabase project, user, database, storage bucket or secret has been created by this change.
- The current GitHub Pages frontend remains a static/local prototype until an authenticated backend adapter is implemented and tested.
- No autonomous external action is enabled. Expense, publication and external-commitment approvals remain human gates.

## Next engineering steps

1. Provision Supabase and apply the migration.
2. Add a server-side approval endpoint using service-role credentials held only in server secrets.
3. Implement authenticated frontend data access and migrate local tasks without overwriting existing browser data.
4. Add private Storage buckets and signed access for deliverables.
5. Apply the job queue migration only after the first two migrations. It creates a durable queue and worker-only claim/finish functions; it does not start a worker or enable autonomous execution by itself.
6. Review [the trusted worker foundation](WORKER-FOUNDATION.md). It is disabled by default and supports only safe transport-test jobs; it is not an autonomous agent runtime. Deploy a trusted worker with service-role credentials held only in server secrets. Verify lease expiry, retry limits, idempotency and audit logging before scheduling work.

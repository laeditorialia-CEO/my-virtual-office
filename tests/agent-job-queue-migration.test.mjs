import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const queue = await readFile(new URL("../supabase/migrations/202612090003_agent_job_queue.sql", import.meta.url), "utf8");

test("la cola registra leases, intentos y claves de idempotencia", () => {
  assert.match(queue, /lease_expires_at timestamptz/i);
  assert.match(queue, /create table if not exists public\.agent_job_attempts/i);
  assert.match(queue, /agent_jobs_idempotency_idx/i);
  assert.match(queue, /for update skip locked/i);
});

test("solo el servidor confiable puede reclamar o finalizar trabajos", () => {
  assert.match(queue, /auth\.role\(\) is distinct from 'service_role'/i);
  assert.match(queue, /revoke all on function public\.claim_next_agent_job[\s\S]*?from public, anon, authenticated/i);
  assert.match(queue, /grant execute on function public\.claim_next_agent_job[\s\S]*?to service_role/i);
  assert.match(queue, /revoke all on function public\.finish_agent_job[\s\S]*?from public, anon, authenticated/i);
});

test("la interfaz solo tiene lectura de cola y de historial", () => {
  assert.match(queue, /alter table public\.agent_jobs enable row level security/i);
  assert.match(queue, /alter table public\.agent_job_attempts enable row level security/i);
  assert.match(queue, /grant select on public\.agent_jobs, public\.agent_job_attempts to authenticated/i);
  assert.doesNotMatch(queue, /grant[^;]*(insert|update|delete)[^;]*public\.agent_jobs to authenticated/i);
});

test("el worker aplica reintentos limitados y solo finaliza su propio lease", () => {
  assert.match(queue, /attempts < max_attempts/i);
  assert.match(queue, /locked_by = p_worker_id/i);
  assert.match(queue, /power\(2, least\(attempts - 1, 6\)\)/i);
});

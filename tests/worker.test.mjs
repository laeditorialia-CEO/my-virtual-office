import test from "node:test";
import assert from "node:assert/strict";
import { createWorker } from "../worker/worker.mjs";

function fakeFetch(responses, calls) {
  return async (url, options) => {
    calls.push({ url, options });
    const next = responses.shift();
    return {
      ok: next?.ok ?? true,
      status: next?.status ?? 200,
      json: async () => next?.body,
      text: async () => next?.text ?? ""
    };
  };
}

test("el worker reclama un trabajo y finaliza el lease con su propio ID", async () => {
  const calls = [];
  const worker = createWorker({
    url: "https://example.supabase.co/",
    serviceRoleKey: "server-only-test-secret",
    workerId: "test-worker",
    fetchImpl: fakeFetch([
      { body: [{ id: "job-1", job_type: "office.healthcheck", payload: {} }] },
      { body: true }
    ], calls)
  });
  const result = await worker.runOnce();
  assert.equal(result.status, "succeeded");
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /claim_next_agent_job$/);
  assert.match(calls[1].url, /finish_agent_job$/);
  assert.equal(JSON.parse(calls[0].options.body).p_worker_id, "test-worker");
  assert.equal(JSON.parse(calls[1].options.body).p_job_id, "job-1");
  assert.equal(calls[1].options.headers.Authorization, "Bearer server-only-test-secret");
});

test("el worker no ejecuta tipos de trabajo que no estén habilitados", async () => {
  const calls = [];
  const worker = createWorker({
    url: "https://example.supabase.co",
    serviceRoleKey: "secret",
    workerId: "worker",
    fetchImpl: fakeFetch([
      { body: [{ id: "job-2", job_type: "publish.book", payload: {} }] },
      { body: true }
    ], calls)
  });
  const result = await worker.runOnce();
  assert.equal(result.status, "failed");
  assert.match(result.error, /no habilitado/);
  assert.equal(JSON.parse(calls[1].options.body).p_succeeded, false);
});

test("el worker queda idle si la cola no devuelve trabajos", async () => {
  const calls = [];
  const worker = createWorker({
    url: "https://example.supabase.co",
    serviceRoleKey: "secret",
    workerId: "worker",
    fetchImpl: fakeFetch([{ body: [] }], calls)
  });
  assert.deepEqual(await worker.runOnce(), { status: "idle" });
  assert.equal(calls.length, 1);
});

test("el worker exige configuración privada de servidor", () => {
  assert.throws(() => createWorker({ url: "https://example.supabase.co" }), /obligatorios/);
});

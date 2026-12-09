import { pathToFileURL } from "node:url";

const handlers = {
  "office.healthcheck": async () => ({ ok: true, service: "my-virtual-office-worker" }),
  "office.echo": async (payload) => ({ ok: true, received: payload })
};

export function createWorker({
  url,
  serviceRoleKey,
  workerId,
  leaseSeconds = 300,
  fetchImpl = fetch,
  handlerRegistry = handlers
}) {
  if (!url || !serviceRoleKey || !workerId) {
    throw new Error("SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y WORKER_ID son obligatorios");
  }
  const baseUrl = url.replace(/\/+$/, "");
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json"
  };

  async function rpc(name, body) {
    const response = await fetchImpl(`${baseUrl}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`Supabase RPC ${name} respondió ${response.status}: ${detail}`);
    }
    return response.json();
  }

  async function runOnce() {
    const claimed = await rpc("claim_next_agent_job", {
      p_worker_id: workerId,
      p_lease_seconds: Math.min(3600, Math.max(30, Number(leaseSeconds) || 300))
    });
    const job = Array.isArray(claimed) ? claimed[0] : claimed;
    if (!job) return { status: "idle" };

    const handler = handlerRegistry[job.job_type];
    let succeeded = false;
    let result = {};
    let error = null;
    try {
      if (typeof handler !== "function") {
        throw new Error(`Tipo de trabajo no habilitado en este worker: ${job.job_type}`);
      }
      result = await handler(job.payload ?? {}, job);
      if (!result || typeof result !== "object" || Array.isArray(result)) {
        throw new Error("El handler debe devolver un objeto JSON");
      }
      succeeded = true;
    } catch (cause) {
      error = String(cause?.message || cause).slice(0, 4000);
    }

    const finished = await rpc("finish_agent_job", {
      p_job_id: job.id,
      p_worker_id: workerId,
      p_succeeded: succeeded,
      p_result: succeeded ? result : {},
      p_error: error
    });
    if (finished !== true) {
      return { status: "lease-lost", jobId: job.id };
    }
    return { status: succeeded ? "succeeded" : "failed", jobId: job.id, error };
  }

  return { runOnce };
}

async function main() {
  if (process.env.WORKER_ENABLED !== "true") {
    console.log("Worker desactivado. Establece WORKER_ENABLED=true solo tras desplegar y verificar Supabase.");
    return;
  }
  const worker = createWorker({
    url: process.env.SUPABASE_URL,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    workerId: process.env.WORKER_ID || `mvo-${process.env.HOSTNAME || "worker"}`,
    leaseSeconds: process.env.WORKER_LEASE_SECONDS
  });
  const pollMs = Math.max(1000, Number(process.env.WORKER_POLL_INTERVAL_MS) || 5000);
  let stopping = false;
  process.on("SIGTERM", () => { stopping = true; });
  process.on("SIGINT", () => { stopping = true; });

  console.log("Worker iniciado", { workerId: process.env.WORKER_ID || "auto", pollMs });
  while (!stopping) {
    try {
      const outcome = await worker.runOnce();
      if (outcome.status !== "idle") console.log("Trabajo procesado", outcome);
    } catch (error) {
      console.error("Error de ciclo del worker:", String(error?.message || error).slice(0, 500));
    }
    if (!stopping) await new Promise(resolve => setTimeout(resolve, pollMs));
  }
  console.log("Worker detenido limpiamente.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error("No se pudo iniciar el worker:", error.message);
    process.exitCode = 1;
  });
}

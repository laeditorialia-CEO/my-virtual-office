import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
const secretKeys = secretKeysRaw ? JSON.parse(secretKeysRaw) : {};
const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !serviceKey) {
  throw new Error("Faltan las credenciales de servidor gestionadas por Supabase");
}

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});

const workerId = `mvo-edge-${Deno.env.get("SB_REGION") || "eu-west"}`;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ ok: false, error: "method_not_allowed" }, { status: 405 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const timestamp = Number(body.timestamp);
  const nonce = String(body.nonce || "");
  const signature = String(body.signature || "");
  if (!Number.isSafeInteger(timestamp) || !/^[0-9a-f-]{36}$/i.test(nonce) || !/^[0-9a-f]{64}$/i.test(signature)) {
    return Response.json({ ok: false, error: "invalid_signature_envelope" }, { status: 401 });
  }

  const { data: valid, error: authError } = await admin.rpc("verify_mvo_worker_request", {
    p_timestamp: timestamp,
    p_nonce: nonce,
    p_signature: signature.toLowerCase()
  });
  if (authError || valid !== true) {
    console.error("Worker request rejected", authError?.message || "invalid or replayed signature");
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const { data: claimed, error: claimError } = await admin.rpc("claim_next_agent_job", {
    p_worker_id: workerId,
    p_lease_seconds: 90
  });
  if (claimError) {
    console.error("Claim failed", claimError.message);
    return Response.json({ ok: false, error: "claim_failed" }, { status: 500 });
  }

  const job = Array.isArray(claimed) ? claimed[0] : claimed;
  if (!job) return Response.json({ ok: true, status: "idle" });

  let succeeded = false;
  let result: Record<string, unknown> = {};
  let error: string | null = null;
  try {
    const payload = job.payload && typeof job.payload === "object" && !Array.isArray(job.payload) ? job.payload : {};
    if (job.job_type === "office.healthcheck") {
      result = { ok: true, service: "my-virtual-office-edge-worker", processedAt: new Date().toISOString() };
    } else if (job.job_type === "office.echo") {
      result = { ok: true, received: payload };
    } else {
      throw new Error(`Tipo de trabajo no habilitado: ${String(job.job_type)}`);
    }
    succeeded = true;
  } catch (cause) {
    error = String(cause instanceof Error ? cause.message : cause).slice(0, 4000);
  }

  const { data: finished, error: finishError } = await admin.rpc("finish_agent_job", {
    p_job_id: job.id,
    p_worker_id: workerId,
    p_succeeded: succeeded,
    p_result: succeeded ? result : {},
    p_error: error
  });

  if (finishError || finished !== true) {
    console.error("Finish failed", finishError?.message || "lease lost");
    return Response.json({ ok: false, status: "finish_failed", jobId: job.id }, { status: 500 });
  }

  return Response.json({ ok: true, status: succeeded ? "succeeded" : "failed", jobId: job.id, error });
});

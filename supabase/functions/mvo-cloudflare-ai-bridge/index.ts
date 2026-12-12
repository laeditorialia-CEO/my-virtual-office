import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const encoder = new TextEncoder();
const MAX_BODY_BYTES = 24_000;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function sign(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  // The function is intended for server-to-server calls from mvo-job-runner only.
  // Keep verify_jwt enabled and additionally require the exact server-side service key.
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
  let secretKeys: Record<string, string> = {};
  try { secretKeys = secretKeysRaw ? JSON.parse(secretKeysRaw) : {}; } catch { return json({ ok: false, error: "server_auth_not_configured" }, 503); }
  const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!serviceKey || !bearer || !constantTimeEqual(bearer, serviceKey)) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  const workerSecret = Deno.env.get("MVO_WORKER_SECRET") || "";
  const workerUrlRaw = Deno.env.get("MVO_WORKER_URL") || "";
  if (workerSecret.length < 32 || !workerUrlRaw) {
    return json({ ok: false, error: "worker_bridge_not_configured" }, 503);
  }

  let workerUrl: URL;
  try {
    workerUrl = new URL(workerUrlRaw);
    if (workerUrl.protocol !== "https:" || workerUrl.username || workerUrl.password || workerUrl.search || workerUrl.hash || workerUrl.pathname !== "/") {
      throw new Error("invalid_worker_url");
    }
  } catch {
    return json({ ok: false, error: "invalid_worker_url" }, 503);
  }

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) return json({ ok: false, error: "request_too_large" }, 413);

  const rawBody = await req.text();
  if (encoder.encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return json({ ok: false, error: "request_too_large" }, 413);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const prompt = typeof payload.prompt === "string" ? payload.prompt.trim() : "";
  const system = typeof payload.system === "string" ? payload.system.trim() : "";
  if (!prompt || prompt.length > 20_000 || system.length > 8_000) {
    return json({ ok: false, error: "invalid_prompt" }, 400);
  }

  // Re-serialize the validated payload once; the HMAC covers exactly the bytes sent to Cloudflare.
  const workerBody = JSON.stringify({ system, prompt });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await sign(workerSecret, timestamp + "." + workerBody);

  try {
    const response = await fetch(new URL("/v1/generate", workerUrl.origin), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mvo-timestamp": timestamp,
        "x-mvo-signature": signature
      },
      body: workerBody,
      signal: AbortSignal.timeout(90_000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return json({
        ok: false,
        error: typeof result?.error === "string" ? result.error : "worker_request_failed",
        upstream_status: response.status
      }, response.status === 401 ? 502 : response.status);
    }
    if (result?.ok !== true || typeof result?.response !== "string" || !result.response.trim()) {
      return json({ ok: false, error: "invalid_worker_response" }, 502);
    }
    return json({
      ok: true,
      provider: "cloudflare",
      model: result.model,
      response: result.response
    });
  } catch {
    return json({ ok: false, error: "worker_unreachable" }, 502);
  }
});

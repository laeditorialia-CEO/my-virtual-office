const MODEL = "@cf/meta/llama-3.1-8b-instruct";
const MAX_BODY_BYTES = 24_000;
const MAX_PROMPT_CHARS = 20_000;
const MAX_OUTPUT_TOKENS = 1_800;
const encoder = new TextEncoder();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function sign(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

async function authorized(request, rawBody, secret) {
  const timestamp = request.headers.get("x-mvo-timestamp") || "";
  const supplied = request.headers.get("x-mvo-signature") || "";
  if (!/^\d{10}$/.test(timestamp) || !/^[a-f0-9]{64}$/i.test(supplied)) return false;
  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (age > 60) return false;
  const expected = await sign(secret, timestamp + "." + rawBody);
  return constantTimeEqual(expected, supplied.toLowerCase());
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "mvo-ai-gateway", provider: "cloudflare-workers-ai" });
    }
    if (request.method !== "POST" || url.pathname !== "/v1/generate") {
      return json({ ok: false, error: "not_found" }, 404);
    }
    if (!env.AI || typeof env.AI.run !== "function") {
      return json({ ok: false, error: "ai_binding_unavailable" }, 503);
    }
    if (typeof env.MVO_WORKER_SECRET !== "string" || env.MVO_WORKER_SECRET.length < 32) {
      return json({ ok: false, error: "worker_auth_not_configured" }, 503);
    }

    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > MAX_BODY_BYTES) return json({ ok: false, error: "request_too_large" }, 413);
    const rawBody = await request.text();
    if (encoder.encode(rawBody).byteLength > MAX_BODY_BYTES) {
      return json({ ok: false, error: "request_too_large" }, 413);
    }
    if (!(await authorized(request, rawBody, env.MVO_WORKER_SECRET))) {
      return json({ ok: false, error: "unauthorized" }, 401);
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return json({ ok: false, error: "invalid_json" }, 400);
    }
    const system = typeof payload.system === "string" ? payload.system.trim() : "";
    const prompt = typeof payload.prompt === "string" ? payload.prompt.trim() : "";
    if (!prompt || prompt.length > MAX_PROMPT_CHARS || system.length > 8_000) {
      return json({ ok: false, error: "invalid_prompt" }, 400);
    }

    try {
      const result = await env.AI.run(MODEL, {
        messages: [
          ...(system ? [{ role: "system", content: system }] : []),
          { role: "user", content: prompt }
        ],
        max_tokens: MAX_OUTPUT_TOKENS,
        temperature: 0.35
      });
      const response = typeof result?.response === "string" ? result.response.trim() : "";
      if (!response) return json({ ok: false, error: "empty_model_response" }, 502);
      return json({ ok: true, provider: "cloudflare", model: MODEL, response });
    } catch {
      return json({ ok: false, error: "workers_ai_execution_failed" }, 502);
    }
  }
};

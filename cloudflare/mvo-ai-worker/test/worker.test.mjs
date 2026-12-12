import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.mjs";

const secret = "test-secret-with-at-least-thirty-two-characters";
const enc = new TextEncoder();
const hex = (buffer) => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, "0")).join("");

async function signedRequest(body, timestamp = String(Math.floor(Date.now() / 1000))) {
  const raw = JSON.stringify(body);
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = hex(await crypto.subtle.sign("HMAC", key, enc.encode(timestamp + "." + raw)));
  return new Request("https://mvo-ai-gateway.example.workers.dev/v1/generate", {
    method: "POST",
    headers: { "content-type": "application/json", "x-mvo-timestamp": timestamp, "x-mvo-signature": signature },
    body: raw
  });
}

test("health endpoint returns only service status", async () => {
  const response = await worker.fetch(new Request("https://example.com/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: "mvo-ai-gateway", provider: "cloudflare-workers-ai" });
});

test("rejects unsigned generation requests", async () => {
  const response = await worker.fetch(new Request("https://example.com/v1/generate", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "test" })
  }), { AI: { run: async () => ({ response: "must not run" }) }, MVO_WORKER_SECRET: secret });
  assert.equal(response.status, 401);
});

test("rejects stale signed requests", async () => {
  const stale = String(Math.floor(Date.now() / 1000) - 120);
  const request = await signedRequest({ prompt: "test" }, stale);
  const response = await worker.fetch(request, { AI: { run: async () => ({ response: "must not run" }) }, MVO_WORKER_SECRET: secret });
  assert.equal(response.status, 401);
});

test("accepts a valid signed request and uses the fixed model", async () => {
  let modelSeen;
  const request = await signedRequest({ system: "Be concise", prompt: "Reply with OK" });
  const response = await worker.fetch(request, {
    MVO_WORKER_SECRET: secret,
    AI: { run: async (model, input) => {
      modelSeen = model;
      assert.equal(input.messages.at(-1).content, "Reply with OK");
      return { response: "OK" };
    } }
  });
  assert.equal(response.status, 200);
  assert.equal(modelSeen, "@cf/meta/llama-3.1-8b-instruct");
  assert.equal((await response.json()).response, "OK");
});

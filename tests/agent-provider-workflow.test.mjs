import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("inline JavaScript scripts in the deployed office compile", () => {
  const html = read("../index.html");
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((match) => {
      const type = match[1].match(/type\s*=\s*["']([^"']+)["']/i)?.[1];
      return !type || /^(text|application)\/javascript$/i.test(type);
    })
    .map((match) => match[2].trim())
    .filter(Boolean);
  assert.ok(scripts.length >= 2, "expected the app's inline JavaScript scripts");
  scripts.forEach((source, index) => {
    assert.doesNotThrow(() => new Script(source), "inline script " + (index + 1) + " must parse");
  });
});

test("provider keys are sent to authenticated RPCs and never stored in browser storage", () => {
  const adapter = read("../backend-adapter.js");
  assert.match(adapter, /client\.rpc\("save_mvo_provider_key"/);
  assert.match(adapter, /await currentUser\(client\)/);
  assert.doesNotMatch(adapter, /localStorage\.(?:setItem|getItem).*apiKey/i);
});

test("agent workflow has owner-scoped Vault access and review-only output", () => {
  const migration = read("../supabase/migrations/20261209203000_mvo_provider_credentials_and_agent_execution.sql");
  const worker = read("../supabase/functions/mvo-job-runner/index.ts");
  const html = read("../index.html");
  assert.match(migration, /private\.mvo_provider_credentials/);
  assert.match(migration, /get_mvo_provider_key/);
  assert.match(migration, /queue_mvo_agent_task/);
  assert.match(worker, /job\.job_type === "agent\.execute"/);
  assert.match(worker, /status: "draft"/);
  assert.match(worker, /status: requiresPublicationApproval \? "review" : "done"/);
  assert.match(worker, /job\.payload\?\.publication_asset === true/);
  assert.match(html, /Guardar clave de forma segura/);
  assert.doesNotMatch(html, /Enviar a /);
  assert.match(html, /enqueueAgentTask\(task\.remote_id,agent\.id\)/);
  assert.match(html, /metadata\?\.publication_asset===true/);
  assert.match(html, /refreshCloudDeliverables\(\)/);
});


test("explicit Cloudflare jobs use the isolated free bridge without paid-provider fallback", () => {
  const worker = read("../supabase/functions/mvo-job-runner/index.ts");
  assert.match(worker, /\["gemini", "groq", "cloudflare"\]/);
  assert.match(worker, /if \(provider !== "cloudflare"\)/);
  assert.match(worker, /primaryProvider === "cloudflare" \? \["cloudflare"\]/);
  assert.match(worker, /functions\/v1\/mvo-cloudflare-ai-bridge/);
  assert.match(worker, /"apikey": serviceKey/);
  assert.match(worker, /candidate === "cloudflare" \? result\?\.response/);
});


test("Cloudflare gateway setup never asks users for account IDs or API tokens", () => {
  const html = read("../index.html");
  const adapter = read("../backend-adapter.js");
  assert.match(html, /gateway privado de My Virtual Office/);
  assert.match(html, /Pendiente de despliegue y prueba real/);
  assert.doesNotMatch(html, /cloudflareAccountId|cloudflareApiToken|saveCloudflareCredentials/);
  assert.doesNotMatch(adapter, /saveCloudflareCredentials/);
  assert.match(html, /testProviderConnection"\)\.disabled=p==="cloudflare"/);
});

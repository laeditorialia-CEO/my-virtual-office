import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
const secretKeys = secretKeysRaw ? JSON.parse(secretKeysRaw) : {};
const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !serviceKey) throw new Error("Missing server-managed Supabase credentials");

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});
const workerId = `mvo-edge-${Deno.env.get("SB_REGION") || "eu-west"}`;

async function executeAgentJob(job: Record<string, any>) {
  const taskId = String(job.payload?.task_id || job.task_id || "");
  if (!taskId || taskId !== job.task_id) throw new Error("Agent job has no matching task id");

  const { data: task, error: taskError } = await admin.from("tasks")
    .select("id,owner_id,project_id,department_id,title,description,status,agent_id")
    .eq("id", taskId).eq("owner_id", job.owner_id).single();
  if (taskError || !task) throw new Error("Task not found or not owned by this account");

  const { data: agent, error: agentError } = await admin.from("agents")
    .select("id,owner_id,department_id,name,role,provider_key,status,configuration")
    .eq("id", job.agent_id).eq("owner_id", job.owner_id).single();
  if (agentError || !agent) throw new Error("Agent not found or not owned by this account");
  const provider = String(agent.provider_key || "");
  if (agent.department_id !== task.department_id || !["openai", "gemini"].includes(provider)) {
    throw new Error("Agent provider or department configuration is invalid");
  }

  const { data: apiKey, error: keyError } = await admin.rpc("get_mvo_provider_key", {
    p_owner_id: job.owner_id, p_provider: provider
  });
  if (keyError || typeof apiKey !== "string" || !apiKey) throw new Error(`${provider} credential is not configured in Vault`);

  const config = agent.configuration && typeof agent.configuration === "object" ? agent.configuration : {};
  const model = typeof config.model === "string" ? config.model : (provider === "gemini" ? "gemini-3.8-flash" : "gpt-4.1-mini");
  const role = String(agent.role || agent.name || "especialista").slice(0, 1000);
  const title = String(task.title || "").slice(0, 500);
  const description = String(task.description || "").slice(0, 12000);

  const systemPrompt = `Eres ${role} dentro de My Virtual Office. Produce un entregable profesional, claro y completo en español. Trabaja únicamente sobre la tarea indicada. No afirmes haber ejecutado acciones externas, publicado, comprado, enviado mensajes ni accedido a sistemas. Si faltan datos, declara supuestos y preguntas pendientes. Entrega el resultado como Markdown listo para revisión humana.`;
  const userPrompt = `TAREA: ${title}\\n\\nDESCRIPCIÓN Y CONTEXTO:\\n${description || "Sin contexto adicional."}\\n\\nPrepara el entregable y añade al final una sección breve de comprobaciones y asuntos pendientes.`;

  let response: Response;
  if (provider === "gemini") {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.35, maxOutputTokens: 6000 }
      }),
      signal: AbortSignal.timeout(90000)
    });
  } else {
    response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, temperature: 0.35, max_tokens: 6000,
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }]
      }),
      signal: AbortSignal.timeout(90000)
    });
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = String(result?.error?.message || `${provider} API returned ${response.status}`);
    throw new Error(message.slice(0, 1000));
  }
  const content = provider === "gemini"
    ? (result?.candidates?.[0]?.content?.parts || []).map((part: any) => typeof part.text === "string" ? part.text : "").join("")
    : result?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new Error("The model returned an empty deliverable");
  const deliverableContent = content.trim().slice(0, 60000);

  const { data: deliverable, error: deliverableError } = await admin.from("deliverables").insert({
    owner_id: job.owner_id,
    project_id: task.project_id,
    task_id: task.id,
    title: `Borrador: ${title}`.slice(0, 240),
    deliverable_type: "document",
    status: "draft",
    metadata: { content: deliverableContent, provider, model, agent_id: agent.id, generated_at: new Date().toISOString() }
  }).select("id,title,status").single();
  if (deliverableError || !deliverable) throw new Error("Could not save the draft deliverable");

  const { error: taskUpdateError } = await admin.from("tasks")
    .update({ status: "review" }).eq("id", task.id).eq("owner_id", job.owner_id);
  if (taskUpdateError) throw new Error("Draft created but task status could not be updated");

  await admin.from("agents").update({ status: "ready" }).eq("id", agent.id).eq("owner_id", job.owner_id);
  await admin.from("activity_logs").insert({
    owner_id: job.owner_id, actor_type: "agent", actor_id: agent.id,
    action: "draft_deliverable_created", entity_type: "deliverable", entity_id: deliverable.id,
    details: { task_id: task.id, model, provider }
  });
  return { ok: true, deliverable_id: deliverable.id, title: deliverable.title, status: "draft", model };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ ok: false, error: "method_not_allowed" }, { status: 405 });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return Response.json({ ok: false, error: "invalid_json" }, { status: 400 }); }

  const timestamp = Number(body.timestamp);
  const nonce = String(body.nonce || "");
  const signature = String(body.signature || "");
  if (!Number.isSafeInteger(timestamp) || !/^[0-9a-f-]{36}$/i.test(nonce) || !/^[0-9a-f]{64}$/i.test(signature)) {
    return Response.json({ ok: false, error: "invalid_signature_envelope" }, { status: 401 });
  }
  const { data: valid, error: authError } = await admin.rpc("verify_mvo_worker_request", {
    p_timestamp: timestamp, p_nonce: nonce, p_signature: signature.toLowerCase()
  });
  if (authError || valid !== true) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const { data: claimed, error: claimError } = await admin.rpc("claim_next_agent_job", {
    p_worker_id: workerId, p_lease_seconds: 90
  });
  if (claimError) return Response.json({ ok: false, error: "claim_failed" }, { status: 500 });
  const job = Array.isArray(claimed) ? claimed[0] : claimed;
  if (!job) return Response.json({ ok: true, status: "idle" });

  let succeeded = false;
  let result: Record<string, unknown> = {};
  let error: string | null = null;
  try {
    if (job.job_type === "office.healthcheck") {
      result = { ok: true, service: "my-virtual-office-edge-worker", processedAt: new Date().toISOString() };
    } else if (job.job_type === "office.echo") {
      result = { ok: true, received: job.payload || {} };
    } else if (job.job_type === "agent.execute") {
      result = await executeAgentJob(job);
    } else {
      throw new Error(`Unsupported job type: ${String(job.job_type)}`);
    }
    succeeded = true;
  } catch (cause) {
    error = String(cause instanceof Error ? cause.message : cause).slice(0, 4000);
    if (job.job_type === "agent.execute" && job.attempts >= job.max_attempts) {
      await admin.from("agents").update({ status: "error" }).eq("id", job.agent_id).eq("owner_id", job.owner_id);
      if (job.task_id) await admin.from("tasks").update({ status: "blocked" }).eq("id", job.task_id).eq("owner_id", job.owner_id);
    }
  }

  const { data: finished, error: finishError } = await admin.rpc("finish_agent_job", {
    p_job_id: job.id, p_worker_id: workerId, p_succeeded: succeeded,
    p_result: succeeded ? result : {}, p_error: error
  });
  if (finishError || finished !== true) {
    return Response.json({ ok: false, status: "finish_failed", jobId: job.id }, { status: 500 });
  }
  return Response.json({ ok: true, status: succeeded ? "succeeded" : "failed", jobId: job.id, error, result: succeeded ? result : undefined });
});

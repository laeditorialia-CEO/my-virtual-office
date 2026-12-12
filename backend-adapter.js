/* My Virtual Office — safe Supabase browser adapter.
 * No service-role key belongs here. The adapter stays dormant until configured.
 */
(function (root) {
  "use strict";

  const TABLES = new Set([
    "departments", "projects", "agents", "tasks",
    "deliverables", "approvals", "activity_logs", "agent_jobs", "agent_job_attempts"
  ]);
  const APPROVAL_CATEGORIES = new Set([
    "expense", "publication", "external_commitment"
  ]);
  let config = null;
  let clientPromise = null;

  function isPrivilegedKey(key) {
    if (/^sb_secret_/i.test(key) || /service[_-]?role/i.test(key)) return true;
    const parts = key.split(".");
    if (parts.length !== 3) return false;
    try {
      const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const decoded = atob(payload + "=".repeat((4 - payload.length % 4) % 4));
      return JSON.parse(decoded).role === "service_role";
    } catch (_) { return false; }
  }

  function validateConfig(value) {
    if (!value || typeof value !== "object") {
      throw new TypeError("Falta la configuración de Supabase.");
    }
    let parsed;
    try { parsed = new URL(value.url); }
    catch (_) { throw new TypeError("La URL de Supabase no es válida."); }
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "https:" && !local) {
      throw new TypeError("Supabase debe usar HTTPS.");
    }
    if (!parsed.hostname.endsWith(".supabase.co") && !local) {
      throw new TypeError("Usa la URL del proyecto Supabase.");
    }
    if (typeof value.anonKey !== "string" || value.anonKey.trim().length < 20) {
      throw new TypeError("Falta la clave pública anon/publishable.");
    }
    if (isPrivilegedKey(value.anonKey.trim())) {
      throw new TypeError("La clave service_role está prohibida en el navegador.");
    }
    return { url: parsed.origin, anonKey: value.anonKey.trim() };
  }

  async function getClient() {
    if (!config) throw new Error("Backend no configurado. La oficina sigue en modo local.");
    if (!clientPromise) {
      clientPromise = import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")
        .then(({ createClient }) => createClient(config.url, config.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        }))
        .catch((error) => { clientPromise = null; throw error; });
    }
    return clientPromise;
  }

  async function checkConnection() {
    const client = await getClient();
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    return { connected: true, authenticated: Boolean(data.session), email: data.session?.user?.email || null };
  }

  async function signUp(email, password) {
    if (!email || !password || password.length < 8) throw new TypeError("Introduce un email y una contraseña de al menos 8 caracteres.");
    const client = await getClient();
    const { data, error } = await client.auth.signUp({
      email, password,
      options: { emailRedirectTo: "https://laeditorialia-ceo.github.io/my-virtual-office/" }
    });
    if (error) throw error;
    return { user: data.user, session: data.session };
  }

  async function resendConfirmation(email, redirectTo) {
    if (!email) throw new TypeError("Introduce el email con el que creaste la cuenta.");
    const client = await getClient();
    const options = redirectTo ? { emailRedirectTo: redirectTo } : undefined;
    const { data, error } = await client.auth.resend({ type: "signup", email, options });
    if (error) throw error;
    return data;
  }

  async function currentUser(client) {
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
      throw new Error("No hay una sesión activa en esta oficina. Inicia sesión aquí y vuelve a intentarlo.");
    }
    const { data, error } = await client.auth.getUser();
    if (error) throw error;
    if (!data.user) throw new Error("La sesión ha caducado. Cierra sesión, vuelve a entrar y repite la operación.");
    return data.user;
  }

  async function list(table, limit) {
    if (!TABLES.has(table)) throw new TypeError("Tabla no permitida.");
    const client = await getClient();
    await currentUser(client);
    const orderColumn = table === "departments" ? "sort_order" : "created_at";
    const { data, error } = await client.from(table)
      .select("*")
      .order(orderColumn, { ascending: table === "departments" })
      .limit(Math.min(Math.max(Number(limit) || 50, 1), 100));
    if (error) throw error;
    return data || [];
  }

  async function createTask(task) {
    if (!task || typeof task.title !== "string" || !task.title.trim()) {
      throw new TypeError("La tarea necesita un título.");
    }
    const client = await getClient();
    const user = await currentUser(client);
    const allowed = ["backlog", "todo", "in_progress", "blocked", "review", "done", "cancelled"];
    const row = {
      owner_id: user.id,
      department_id: String(task.department_id || "direccion-general"),
      title: task.title.trim().slice(0, 240),
      description: String(task.description || "").slice(0, 10000),
      status: allowed.includes(task.status) ? task.status : "backlog",
      priority: ["low", "normal", "high", "urgent"].includes(task.priority) ? task.priority : "normal"
    };
    if (task.project_id) row.project_id = task.project_id;
    if (task.agent_id) row.agent_id = task.agent_id;
    if (task.due_at) row.due_at = task.due_at;
    const { data, error } = await client.from("tasks").insert(row).select().single();
    if (error) throw error;
    return data;
  }

  async function updateTask(taskId, changes) {
    if (!taskId || !changes || typeof changes !== "object") throw new TypeError("Cambios de tarea no válidos.");
    const allowed = ["backlog", "todo", "in_progress", "blocked", "review", "done", "cancelled"];
    const patch = {};
    if (typeof changes.status === "string" && allowed.includes(changes.status)) patch.status = changes.status;
    if (typeof changes.title === "string" && changes.title.trim()) patch.title = changes.title.trim().slice(0, 240);
    if (!Object.keys(patch).length) throw new TypeError("No hay cambios válidos para guardar.");
    const client = await getClient();
    await currentUser(client);
    const { data, error } = await client.from("tasks").update(patch).eq("id", taskId).select().single();
    if (error) throw error;
    return data;
  }


  async function saveProviderKey(apiKey, provider) {
    provider = String(provider || "gemini").toLowerCase();
    /* My Virtual Office — safe Supabase browser adapter.
 * No service-role key belongs here. The adapter stays dormant until configured.
 */
(function (root) {
  "use strict";

  const TABLES = new Set([
    "departments", "projects", "agents", "tasks",
    "deliverables", "approvals", "activity_logs", "agent_jobs", "agent_job_attempts"
  ]);
  const APPROVAL_CATEGORIES = new Set([
    "expense", "publication", "external_commitment"
  ]);
  let config = null;
  let clientPromise = null;

  function isPrivilegedKey(key) {
    if (/^sb_secret_/i.test(key) || /service[_-]?role/i.test(key)) return true;
    const parts = key.split(".");
    if (parts.length !== 3) return false;
    try {
      const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const decoded = atob(payload + "=".repeat((4 - payload.length % 4) % 4));
      return JSON.parse(decoded).role === "service_role";
    } catch (_) { return false; }
  }

  function validateConfig(value) {
    if (!value || typeof value !== "object") {
      throw new TypeError("Falta la configuración de Supabase.");
    }
    let parsed;
    try { parsed = new URL(value.url); }
    catch (_) { throw new TypeError("La URL de Supabase no es válida."); }
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "https:" && !local) {
      throw new TypeError("Supabase debe usar HTTPS.");
    }
    if (!parsed.hostname.endsWith(".supabase.co") && !local) {
      throw new TypeError("Usa la URL del proyecto Supabase.");
    }
    if (typeof value.anonKey !== "string" || value.anonKey.trim().length < 20) {
      throw new TypeError("Falta la clave pública anon/publishable.");
    }
    if (isPrivilegedKey(value.anonKey.trim())) {
      throw new TypeError("La clave service_role está prohibida en el navegador.");
    }
    return { url: parsed.origin, anonKey: value.anonKey.trim() };
  }

  async function getClient() {
    if (!config) throw new Error("Backend no configurado. La oficina sigue en modo local.");
    if (!clientPromise) {
      clientPromise = import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")
        .then(({ createClient }) => createClient(config.url, config.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        }))
        .catch((error) => { clientPromise = null; throw error; });
    }
    return clientPromise;
  }

  async function checkConnection() {
    const client = await getClient();
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    return { connected: true, authenticated: Boolean(data.session), email: data.session?.user?.email || null };
  }

  async function signUp(email, password) {
    if (!email || !password || password.length < 8) throw new TypeError("Introduce un email y una contraseña de al menos 8 caracteres.");
    const client = await getClient();
    const { data, error } = await client.auth.signUp({
      email, password,
      options: { emailRedirectTo: "https://laeditorialia-ceo.github.io/my-virtual-office/" }
    });
    if (error) throw error;
    return { user: data.user, session: data.session };
  }

  async function resendConfirmation(email, redirectTo) {
    if (!email) throw new TypeError("Introduce el email con el que creaste la cuenta.");
    const client = await getClient();
    const options = redirectTo ? { emailRedirectTo: redirectTo } : undefined;
    const { data, error } = await client.auth.resend({ type: "signup", email, options });
    if (error) throw error;
    return data;
  }

  async function currentUser(client) {
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
      throw new Error("No hay una sesión activa en esta oficina. Inicia sesión aquí y vuelve a intentarlo.");
    }
    const { data, error } = await client.auth.getUser();
    if (error) throw error;
    if (!data.user) throw new Error("La sesión ha caducado. Cierra sesión, vuelve a entrar y repite la operación.");
    return data.user;
  }

  async function list(table, limit) {
    if (!TABLES.has(table)) throw new TypeError("Tabla no permitida.");
    const client = await getClient();
    await currentUser(client);
    const orderColumn = table === "departments" ? "sort_order" : "created_at";
    const { data, error } = await client.from(table)
      .select("*")
      .order(orderColumn, { ascending: table === "departments" })
      .limit(Math.min(Math.max(Number(limit) || 50, 1), 100));
    if (error) throw error;
    return data || [];
  }

  async function createTask(task) {
    if (!task || typeof task.title !== "string" || !task.title.trim()) {
      throw new TypeError("La tarea necesita un título.");
    }
    const client = await getClient();
    const user = await currentUser(client);
    const allowed = ["backlog", "todo", "in_progress", "blocked", "review", "done", "cancelled"];
    const row = {
      owner_id: user.id,
      department_id: String(task.department_id || "direccion-general"),
      title: task.title.trim().slice(0, 240),
      description: String(task.description || "").slice(0, 10000),
      status: allowed.includes(task.status) ? task.status : "backlog",
      priority: ["low", "normal", "high", "urgent"].includes(task.priority) ? task.priority : "normal"
    };
    if (task.project_id) row.project_id = task.project_id;
    if (task.agent_id) row.agent_id = task.agent_id;
    if (task.due_at) row.due_at = task.due_at;
    const { data, error } = await client.from("tasks").insert(row).select().single();
    if (error) throw error;
    return data;
  }

  async function updateTask(taskId, changes) {
    if (!taskId || !changes || typeof changes !== "object") throw new TypeError("Cambios de tarea no válidos.");
    const allowed = ["backlog", "todo", "in_progress", "blocked", "review", "done", "cancelled"];
    const patch = {};
    if (typeof changes.status === "string" && allowed.includes(changes.status)) patch.status = changes.status;
    if (typeof changes.title === "string" && changes.title.trim()) patch.title = changes.title.trim().slice(0, 240);
    if (!Object.keys(patch).length) throw new TypeError("No hay cambios válidos para guardar.");
    const client = await getClient();
    await currentUser(client);
    const { data, error } = await client.from("tasks").update(patch).eq("id", taskId).select().single();
    if (error) throw error;
    return data;
  }


  async function saveProviderKey(apiKey, provider) {
    provider = String(provider || "gemini").toLowerCase();
    if (!["gemini", "groq"].includes(provider)) throw new TypeError("Proveedor no admitido.");
    if (typeof apiKey !== "string" || apiKey.trim().length < 20) throw new TypeError("Introduce una clave API válida.");
    const client = await getClient();
    await currentUser(client);
    const { data, error } = await client.rpc("save_mvo_provider_key", { p_provider: provider, p_api_key: apiKey.trim() });
    if (error) throw error;
    return data;
  }

  async function saveCloudflareCredentials(accountId, apiToken) {
    if (!/^[a-f0-9]{32}$/i.test(String(accountId || ""))) throw new TypeError("Account ID no válido.");
    if (typeof apiToken !== "string" || apiToken.trim().length < 20) throw new TypeError("API Token no válido.");
    const client = await getClient();
    await currentUser(client);
    const payload = JSON.stringify({ accountId: String(accountId).toLowerCase(), apiToken: apiToken.trim() });
    const { data, error } = await client.rpc("save_mvo_provider_key", { p_provider: "cloudflare", p_api_key: payload });
    if (error) throw error;
    return data;
  }

  async function configureAgent(agentId, model, provider) {
    if (!agentId) throw new TypeError("Selecciona un agente.");
    provider = String(provider || "gemini").toLowerCase();
    if (!["gemini", "groq", "cloudflare"].includes(provider)) throw new TypeError("Proveedor no admitido.");
    const client = await getClient();
    await currentUser(client);
    const defaultModel = provider === "gemini" ? "gemini-3.6-flash" : provider === "groq" ? "openai/gpt-oss-20b" : "@cf/meta/llama-3.1-8b-instruct";
    const { data, error } = await client.rpc("configure_mvo_agent", {
      p_agent_id: agentId, p_provider: provider, p_model: String(model || defaultModel).trim()
    });
    if (error) throw error;
    return data;
  }

  async function testProvider(provider) {
    provider = String(provider || "gemini").toLowerCase();
    if (!["gemini", "groq", "cloudflare"].includes(provider)) throw new TypeError("Proveedor no admitido.");
    const client = await getClient();
    await currentUser(client);
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw sessionError;
    const token = sessionData.session?.access_token;
    if (!token) throw new Error("Inicia sesión antes de probar el proveedor.");
    const { data, error } = await client.functions.invoke("mvo-test-provider", {
      body: { provider },
      headers: { Authorization: "Bearer " + token }
    });
    if (error) throw error;
    if (!data?.ok) throw new Error(data?.error || "El proveedor no ha superado la prueba.");
    return data;
  }

  async function enqueueAgentTask(taskId, agentId) {
    if (!taskId || !agentId) throw new TypeError("Falta la tarea o el agente.");
    const client = await getClient();
    await currentUser(client);
    const { data, error } = await client.rpc("queue_mvo_agent_task", { p_task_id: taskId, p_agent_id: agentId });
    if (error) throw error;
    return data;
  }

  async function requestApproval(request) {
    if (!request || !APPROVAL_CATEGORIES.has(request.category)) {
      throw new TypeError("Tipo de aprobación no válido.");
    }
    if (typeof request.title !== "string" || !request.title.trim()) {
      throw new TypeError("La solicitud necesita un título.");
    }
    const client = await getClient();
    const user = await currentUser(client);
    const row = {
      owner_id: user.id,
      category: request.category,
      title: request.title.trim().slice(0, 240),
      description: String(request.description || "").slice(0, 10000),
      payload: request.payload && typeof request.payload === "object" && !Array.isArray(request.payload)
        ? request.payload : {},
      status: "pending"
    };
    const { data, error } = await client.from("approvals").insert(row).select().single();
    if (error) throw error;
    return data;
  }


  async function decideApproval(approvalId, decision, note) {
    if (!approvalId || !["approved", "rejected"].includes(decision)) {
      throw new TypeError("Decisión de aprobación no válida.");
    }
    const client = await getClient();
    await currentUser(client);
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw sessionError;
    const token = sessionData.session?.access_token;
    if (!token) throw new Error("No hay una sesión activa para registrar la decisión.");
    const { data, error } = await client.functions.invoke("mvo-approval-decision", {
      body: { approval_id: approvalId, decision, note: String(note || "").slice(0, 1000) },
      headers: { Authorization: "Bearer " + token }
    });
    if (error) throw error;
    if (!data?.ok) throw new Error(data?.error || "No se pudo registrar la decisión.");
    return data;
  }

  async function metricoolAction(action, params = {}) {
    if (!["start", "status", "probe", "analytics"].includes(action)) throw new TypeError("Acción de Metricool no permitida.");
    const client = await getClient();
    await currentUser(client);
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw sessionError;
    const token = sessionData.session?.access_token;
    if (!token) throw new Error("Inicia sesión en My Virtual Office antes de conectar Metricool.");
    const { data, error } = await client.functions.invoke("mvo-metricool", {
      body: { ...(params && typeof params === "object" ? params : {}), action },
      headers: { Authorization: "Bearer " + token }
    });
    if (error) throw error;
    if (!data?.ok) throw new Error(data?.error || "No se pudo completar la operación de Metricool.");
    return data;
  }

  async function startInstagramOAuth() {
    const client = await getClient();
    await currentUser(client);
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw sessionError;
    const token = sessionData.session?.access_token;
    if (!token) throw new Error("Inicia sesión en My Virtual Office antes de conectar Instagram.");
    const { data, error } = await client.functions.invoke("instagram-oauth-callback", {
      body: { action: "start" },
      headers: { Authorization: "Bearer " + token }
    });
    if (error) {
      if (data?.required_secrets) throw new Error("Faltan las credenciales privadas de Instagram en Supabase: " + data.required_secrets.join(" y ") + ".");
      throw error;
    }
    if (!data?.ok || !data.authorization_url) {
      const missing = data?.required_secrets;
      if (missing) throw new Error("Faltan las credenciales privadas de Instagram en Supabase: " + missing.join(" y ") + ".");
      throw new Error(data?.error || "No se pudo iniciar la autorización de Instagram.");
    }
    window.location.assign(data.authorization_url);
    return true;
  }

  root.MVOBackend = Object.freeze({
    configure(value) {
      const nextConfig = validateConfig(value);
      // Keep the existing Supabase client (and its persisted auth session)
      // when the public project configuration has not changed.
      if (config && config.url === nextConfig.url && config.anonKey === nextConfig.anonKey) {
        return { configured: true, mode: "supabase" };
      }
      config = nextConfig;
      clientPromise = null;
      return { configured: true, mode: "supabase" };
    },
    status() {
      return { configured: Boolean(config), mode: config ? "supabase" : "local" };
    },
    checkConnection,
    async signUp(email, password) { return signUp(email, password); },
    async resendConfirmation(email, redirectTo) { return resendConfirmation(email, redirectTo); },
    async signIn(email, password) {
      if (!email || !password) throw new TypeError("Introduce email y contraseña.");
      const client = await getClient();
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      // Do not report a successful login until the same client can read
      // the persisted session and verify the authenticated user.
      if (!data.session) throw new Error("Supabase aceptó el acceso, pero no devolvió una sesión. Vuelve a iniciar sesión.");
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) throw new Error("El acceso se validó, pero la sesión no se ha guardado en este navegador. Comprueba que el navegador permite almacenamiento del sitio y vuelve a intentarlo.");
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("No se pudo verificar la sesión iniciada. Vuelve a iniciar sesión.");
      return userData.user;
    },
    async signOut() {
      const client = await getClient();
      const { error } = await client.auth.signOut();
      if (error) throw error;
    },
    async getUser() {
      return currentUser(await getClient());
    },
    onAuthStateChange(callback) {
      if (typeof callback !== "function") throw new TypeError("El observador de sesión no es válido.");
      let active = true;
      getClient().then(client => {
        if (!active) return;
        const { data } = client.auth.onAuthStateChange((event, session) => {
          if (active) callback({ event, authenticated: Boolean(session), email: session?.user?.email || null });
        });
        unsubscribe = () => data.subscription.unsubscribe();
      }).catch(() => {});
      let unsubscribe = () => {};
      return () => { active = false; unsubscribe(); };
    },
    list,
    createTask,
    updateTask,
    saveProviderKey,
    saveCloudflareCredentials,
    testProvider,
    configureAgent,
    enqueueAgentTask,
    requestApproval,
    decideApproval,
    startInstagramOAuth,
    metricoolAction
  });
})(window);


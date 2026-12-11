/* My Virtual Office — panel privado de Dirección General */
(() => {
  const tabs = document.querySelector(".tabs");
  if (!tabs || document.getElementById("ownerInboxTab")) return;
  const tab = document.createElement("button");
  tab.className = "tab";
  tab.id = "ownerInboxTab";
  tab.dataset.tab = "ownerInbox";
  tab.textContent = "Mi panel";
  tabs.appendChild(tab);

  const view = document.createElement("section");
  view.id = "ownerInbox";
  view.className = "view hidden";
  view.innerHTML = `
    <div class="panel">
      <div class="sectionhead"><div><h3>Mi panel · Dirección general</h3><small class="muted">Todo lo que necesita tu intervención, revisión o decisión.</small></div><button class="primary" id="ownerInboxRefresh">Actualizar</button></div>
      <div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="stat"><b id="ownerPendingCount">—</b><span>REVISIONES PENDIENTES</span></div>
        <div class="stat"><b id="ownerApprovalCount">—</b><span>DECISIONES / APROBACIONES</span></div>
        <div class="stat"><b id="ownerErrorCount">—</b><span>FALLOS QUE REQUIEREN ATENCIÓN</span></div>
      </div>
      <div class="panel" style="margin-top:12px"><h3>1 · Tu revisión e informes</h3><p class="muted">Informes y entregables que los empleados han dejado para Dirección.</p><div id="ownerReports" class="tasklist"><p class="muted">Inicia sesión y pulsa Actualizar.</p></div></div>
      <div class="panel" style="margin-top:12px"><h3>2 · Decisiones y aprobaciones</h3><p class="muted">Solicitudes que requieren una decisión tuya antes de continuar.</p><div id="ownerApprovals" class="tasklist"><p class="muted">Sin datos cargados.</p></div></div>
      <div class="panel" style="margin-top:12px"><h3>3 · Fallos y automatizaciones detenidas</h3><p class="muted">Errores de ejecución, reintentos agotados y tareas bloqueadas.</p><div id="ownerFailures" class="tasklist"><p class="muted">Sin datos cargados.</p></div></div>
      <div class="panel" style="margin-top:12px"><h3>4 · Actividad reciente</h3><div id="ownerActivity" class="tasklist"><p class="muted">Sin datos cargados.</p></div></div>
      <p class="muted" id="ownerInboxStatus" role="status" style="margin-top:12px">El panel muestra información real de Supabase; no inventa revisiones ni fallos.</p>
    </div>`;
  document.querySelector("main.shell").appendChild(view);

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  }
  function when(value) {
    if (!value) return "Fecha no disponible";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? esc(value) : d.toLocaleString("es-ES");
  }
  function item(title, detail, meta) {
    return `<article class="task"><div style="min-width:0;flex:1"><strong>${esc(title)}</strong><small>${esc(detail)}</small><small>${esc(meta)}</small></div></article>`;
  }
  async function refresh() {
    const status = document.getElementById("ownerInboxStatus");
    const button = document.getElementById("ownerInboxRefresh");
    if (!window.MVOBackend || !window.MVOBackend.status().configured) {
      status.textContent = "Conecta Supabase e inicia sesión para cargar tu bandeja.";
      return;
    }
    button.disabled = true;
    status.textContent = "Consultando informes, aprobaciones y fallos…";
    try {
      const [deliverables, approvals, jobs, tasks, activity] = await Promise.all([
        MVOBackend.list("deliverables", 100),
        MVOBackend.list("approvals", 100),
        MVOBackend.list("agent_jobs", 100),
        MVOBackend.list("tasks", 100),
        MVOBackend.list("activity_logs", 100)
      ]);
      const reports = deliverables.filter(x => ["draft","in_review"].includes(x.status)).map(x => ({title:x.title, detail:x.metadata?.content || x.metadata?.summary || "Entregable pendiente de revisión.", meta:"Entregable · "+x.status+" · "+when(x.created_at)}));
      const reviewTasks = tasks.filter(x => x.status === "review").map(x => ({title:x.title, detail:x.description || "El empleado ha enviado esta tarea a revisión.", meta:"Tarea · En revisión · "+when(x.updated_at || x.created_at)}));
      const reviewItems = [...reports, ...reviewTasks];
      const pending = approvals.filter(x => x.status === "pending");
      const failedJobs = jobs.filter(x => x.status === "failed");
      const blockedTasks = tasks.filter(x => x.status === "blocked");
      const failures = [...failedJobs.map(x => ({title:"Trabajo automático fallido",detail:x.last_error || "El ejecutor registró un fallo sin mensaje.",meta:"Intentos: "+x.attempts+"/"+x.max_attempts+" · "+when(x.updated_at)})), ...blockedTasks.map(x => ({title:"Tarea bloqueada: "+x.title,detail:x.description || "Necesita diagnóstico.",meta:"Departamento: "+x.department_id+" · "+when(x.updated_at)}))];
      document.getElementById("ownerPendingCount").textContent = reviewItems.length;
      document.getElementById("ownerApprovalCount").textContent = pending.length;
      document.getElementById("ownerErrorCount").textContent = failures.length;
      document.getElementById("ownerReports").innerHTML = reviewItems.length ? reviewItems.map(x => item(x.title, x.detail, x.meta)).join("") : '<p class="muted">No hay informes, entregables ni tareas pendientes de revisión.</p>';
      document.getElementById("ownerApprovals").innerHTML = pending.length ? pending.map(x => item(x.title, x.description, "Tipo: "+x.category+" · "+when(x.created_at))).join("") : '<p class="muted">No hay decisiones pendientes.</p>';
      document.getElementById("ownerFailures").innerHTML = failures.length ? failures.map(x => item(x.title,x.detail,x.meta)).join("") : '<p class="muted">No hay fallos ni tareas bloqueadas registrados.</p>';
      document.getElementById("ownerActivity").innerHTML = activity.length ? activity.slice(0,15).map(x => item(x.action, x.details ? JSON.stringify(x.details) : x.entity_type || "Actividad registrada", when(x.created_at))).join("") : '<p class="muted">Todavía no hay actividad registrada.</p>';
      status.textContent = "Actualizado: "+new Date().toLocaleString("es-ES")+". Los datos proceden de tu cuenta de My Virtual Office.";
    } catch (error) {
      status.textContent = "No se pudo cargar la bandeja: "+(error.message || String(error));
    } finally { button.disabled = false; }
  }
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === tab));
    document.querySelectorAll(".view").forEach(x => x.classList.toggle("hidden", x === view));
    refresh();
  });
  document.getElementById("ownerInboxRefresh").addEventListener("click", refresh);
  window.addEventListener("mvo:session-ready", refresh);
})();
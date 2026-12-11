/* My Virtual Office — vista de Redes para Dirección */
(() => {
  const tabs = document.querySelector(".tabs");
  const shell = document.querySelector("main.shell");
  if (!tabs || !shell || document.getElementById("redesTab")) return;

  const tab = document.createElement("button");
  tab.className = "tab";
  tab.id = "redesTab";
  tab.dataset.tab = "redesView";
  tab.textContent = "Redes";
  tabs.appendChild(tab);

  const view = document.createElement("section");
  view.id = "redesView";
  view.className = "view hidden";
  view.innerHTML = `
    <div class="panel">
      <div class="sectionhead"><div><h3>Redes · Instagram</h3><small class="muted">@lapandillademedianoche · Informes recibidos e incidencias que requieren tu atención.</small></div></div>
      <div class="panel" style="margin-top:12px">
        <h3>Equipo de Redes</h3>
        <p class="muted" style="margin:0 0 10px">Todos los empleados asignados a Redes y comunidad, con su estado actual.</p>
        <div id="redesEmployees" class="agentlist"><p class="muted">Conecta la oficina para consultar el equipo.</p></div>
      </div>
      <div class="panel" style="margin-top:12px">
        <h3>Informes recibidos</h3>
        <div id="redesReportFiles" class="tasklist"><p class="muted">Todavía no se han cargado informes.</p></div>
      </div>
      <div class="panel" id="redesIncidentsPanel" style="margin-top:12px;display:none">
        <h3>Incidencias que requieren tu intervención</h3>
        <div id="redesIncidents" class="tasklist"></div>
      </div>
      <p class="muted" id="redesStatus" role="status" style="margin-top:12px"></p>
    </div>`;
  shell.appendChild(view);

  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const when = value => {
    if (!value) return "Fecha no disponible";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? esc(value) : d.toLocaleString("es-ES");
  };
  const article = (title, detail, meta, error=false) =>
    '<article class="task"><div style="min-width:0;flex:1">' +
    (error ? '<span class="mvo-status-tag mvo-status-error">🟡🟥 INCIDENCIA</span>' : '') +
    '<strong>' + esc(title) + '</strong><small>' + esc(detail) + '</small><small>' + esc(meta) + '</small></div></article>';

  const style = document.createElement("style");
  style.textContent = '.mvo-status-tag{display:inline-flex;align-items:center;width:max-content;max-width:100%;margin:0 0 7px;padding:4px 8px;border-radius:999px;font-size:10px;font-weight:800;border:1px solid #b45c4a;color:#ffe49a;background:linear-gradient(110deg,#493b19 0 49%,#51202c 51% 100%)}body.mvo-redes-view .hero,body.mvo-redes-view .stats{display:none!important}';
  document.head.appendChild(style);

  async function loadReportsAndIncidents() {
    const status = document.getElementById("redesStatus");
    const button = null;
    if (!window.MVOBackend || !MVOBackend.status().configured) {
      status.textContent = "Conecta la oficina para consultar el equipo y los informes.";
      document.getElementById("redesEmployees").innerHTML = '<p class="muted">Equipo pendiente de conexión.</p>';
      return;
    }
    status.textContent = "Consultando informes e incidencias de Redes…";
    try {
      const [tasks, deliverables, agents, jobs] = await Promise.all([
        MVOBackend.list("tasks", 100),
        MVOBackend.list("deliverables", 100),
        MVOBackend.list("agents", 100),
        MVOBackend.list("agent_jobs", 100)
      ]);
      const socialAgents = agents.filter(a => a.department_id === "redes-comunidad");
      const socialJobs = jobs.filter(j => socialAgents.some(a => a.id === j.agent_id));
      const employeeState = a => {
        const related = socialJobs.filter(j => j.agent_id === a.id);
        if (a.status === "error" || related.some(j => j.status === "failed")) return {cls:"mvo-status-error",label:"🟡🟥 ERROR"};
        if (a.status === "working" || related.some(j => j.status === "running")) return {cls:"mvo-status-green",label:"🟢 TRABAJANDO"};
        if (a.status === "paused") return {cls:"mvo-status-yellow",label:"🟡 PAUSADO"};
        if (a.status === "ready") return {cls:"mvo-status-green",label:"🟢 ACTIVO · DISPONIBLE"};
        if (a.status === "planned") return {cls:"mvo-status-yellow",label:"🟡 PENDIENTE DE ACTIVAR"};
        if (a.status === "retired") return {cls:"mvo-status-yellow",label:"🟡 INACTIVO"};
        return {cls:"mvo-status-yellow",label:"🟡 "+esc(a.status || "SIN ESTADO").toUpperCase()};
      };
      document.getElementById("redesEmployees").innerHTML = socialAgents.length ? socialAgents.map(a => {
        const state = employeeState(a);
        const lastError = socialJobs.find(j => j.agent_id === a.id && j.status === "failed" && j.last_error);
        return '<article class="agent"><div class="avatar">IG</div><div style="min-width:0;flex:1"><b>' + esc(a.name) + '</b><small>' + esc(a.role || "Redes y comunidad") + '</small>' + (lastError ? '<small style="color:#ff8297;overflow-wrap:anywhere">Fallo: ' + esc(lastError.last_error) + '</small>' : '') + '</div><span class="mvo-status-tag ' + state.cls + '">' + state.label + '</span></article>';
      }).join("") : '<p class="muted">No hay empleados registrados en Redes en la base de datos.</p>';
      const socialTasks = tasks.filter(t => t.department_id === "redes-comunidad");
      const socialTaskIds = new Set(socialTasks.map(t => t.id));
      const reportFiles = deliverables.filter(d =>
        socialTaskIds.has(d.task_id) && (d.deliverable_type === "report" || d.metadata?.report === true || d.metadata?.category === "report")
      );
      const taskById = new Map(socialTasks.map(t => [t.id,t]));
      document.getElementById("redesReportFiles").innerHTML = reportFiles.length
        ? reportFiles.map(d => {
            const task = taskById.get(d.task_id);
            const body = d.metadata?.content || d.metadata?.summary || d.metadata?.report_text || d.metadata?.body || "";
            return '<article class="task"><div style="min-width:0;flex:1"><strong>' + esc(d.title) + '</strong><small>' + esc(task?.title || "Informe de Redes") + ' · ' + esc(when(d.created_at)) + '</small>' +
              (body ? '<details style="margin-top:8px"><summary style="cursor:pointer;color:var(--cyan)">Abrir informe</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px;color:var(--ink)">' + esc(body) + '</div></details>' : '<small>Documento recibido; el contenido no está disponible en los campos consultados.</small>') +
              '</div></article>';
          }).join("")
        : '<p class="muted">Todavía no se han recibido informes.</p>';

      const incidents = socialTasks.filter(t => ["blocked","failed"].includes(String(t.status || "").toLowerCase()));
      const incidentsPanel = document.getElementById("redesIncidentsPanel");
      incidentsPanel.style.display = incidents.length ? "" : "none";
      document.getElementById("redesIncidents").innerHTML = incidents.map(t =>
        article(t.title || "Incidencia en Redes", t.description || "La tarea está bloqueada o ha fallado.", "Estado: " + t.status + " · " + when(t.updated_at || t.created_at), true)
      ).join("");
      status.textContent = "Informes e incidencias consultados: " + new Date().toLocaleString("es-ES") + ".";
    } catch (error) {
      status.textContent = "No se pudieron cargar los informes: " + (error.message || String(error));
    }
  }


  tab.addEventListener("click", () => {
    document.body.classList.add("mvo-redes-view");
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === tab));
    document.querySelectorAll(".view").forEach(x => x.classList.toggle("hidden", x !== view));
    loadReportsAndIncidents();
  });
  tabs.querySelectorAll(".tab:not(#redesTab)").forEach(otherTab => otherTab.addEventListener("click", () => {
    document.body.classList.remove("mvo-redes-view");
  }));
  window.addEventListener("mvo:session-ready", loadReportsAndIncidents);
})();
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
        <div id="redesEmployees" class="redes-team"><p class="muted">Conecta la oficina para consultar el equipo.</p></div>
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
  style.textContent = `
    .mvo-status-tag{display:inline-flex;align-items:center;width:max-content;max-width:100%;margin:0 0 7px;padding:4px 8px;border-radius:999px;font-size:10px;font-weight:800;border:1px solid #b45c4a;color:#ffe49a;background:linear-gradient(110deg,#493b19 0 49%,#51202c 51% 100%)}
    .redes-team{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px}
    .redes-employee{position:relative;display:flex;flex-direction:column;gap:12px;min-height:145px;padding:16px;text-align:left;color:var(--ink);background:linear-gradient(145deg,#222d50,#171e39);border:1px solid #3b496e;border-radius:15px;cursor:pointer;transition:transform .18s,border-color .18s,box-shadow .18s}
    .redes-employee:hover{transform:translateY(-2px);border-color:var(--cyan);box-shadow:0 10px 24px #050a1b66}
    .redes-employee-top{display:flex;align-items:center;gap:11px}
    .redes-employee-icon{width:42px;height:42px;display:grid;place-items:center;border-radius:13px;background:linear-gradient(145deg,#344775,#263455);font-size:20px}
    .redes-employee-name{font-size:14px;font-weight:800;line-height:1.25}
    .redes-employee-role{font-size:11px;color:var(--muted);margin-top:4px}
    .redes-employee-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto}
    .redes-employee-open{font-size:11px;color:var(--cyan);font-weight:700}
    .redes-detail{background:linear-gradient(145deg,#202b4d,#171e39);border:1px solid #46577f;border-radius:16px;padding:18px}
    .redes-back{border:1px solid #4a5687;background:#30385e;color:var(--ink);border-radius:9px;padding:8px 11px;font-weight:700;margin-bottom:16px}
    .redes-detail-head{display:flex;align-items:center;gap:13px;margin-bottom:16px}
    .redes-detail-icon{width:54px;height:54px;border-radius:16px;display:grid;place-items:center;background:linear-gradient(145deg,#344775,#263455);font-size:25px}
    .redes-detail h4{margin:0;font-size:17px}
    .redes-detail p{color:var(--muted);font-size:13px;line-height:1.6}
    .redes-detail-block{padding:13px;margin-top:10px;border-radius:12px;background:#111a32;border:1px solid #303d60}
    .redes-detail-block strong{font-size:11px;color:#8ce9e5;text-transform:uppercase;letter-spacing:.06em}
    .redes-detail-block p{margin:7px 0 0;color:var(--ink);overflow-wrap:anywhere}
    body.mvo-redes-view .hero,body.mvo-redes-view .stats{display:none!important}
  `;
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
      const employeeHost = document.getElementById("redesEmployees");
      const renderEmployeeCards = () => {
        employeeHost.className = "redes-team";
        employeeHost.innerHTML = socialAgents.length ? socialAgents.map((a,i) => {
          const state = employeeState(a);
          return '<button type="button" class="redes-employee" data-agent-id="' + esc(a.id) + '">' +
            '<div class="redes-employee-top"><span class="redes-employee-icon">📣</span><div><div class="redes-employee-name">' + esc(a.name) + '</div><div class="redes-employee-role">' + esc(a.role || "Redes y comunidad") + '</div></div></div>' +
            '<div class="redes-employee-foot"><span class="mvo-status-tag ' + state.cls + '">' + state.label + '</span><span class="redes-employee-open">Ver ficha →</span></div></button>';
        }).join("") : '<p class="muted">No hay empleados registrados en Redes en la base de datos.</p>';
      };
      renderEmployeeCards();
      employeeHost.onclick = event => {
        const card = event.target.closest("[data-agent-id]");
        if (!card) return;
        const a = socialAgents.find(item => String(item.id) === card.dataset.agentId);
        if (!a) return;
        const state = employeeState(a);
        const related = socialJobs.filter(j => j.agent_id === a.id);
        const lastError = related.find(j => j.status === "failed" && j.last_error);
        const description = a.description || a.objective || a.instructions || a.mission || a.role_description || "Este puesto forma parte del departamento de Redes y comunidad. Su función es apoyar el crecimiento de Instagram, la atención de la comunidad y el seguimiento de resultados.";
        employeeHost.className = "";
        employeeHost.innerHTML = '<div class="redes-detail"><button type="button" class="redes-back" id="redesBack">← Volver al equipo</button>' +
          '<div class="redes-detail-head"><span class="redes-detail-icon">📣</span><div><h4>' + esc(a.name) + '</h4><p style="margin:5px 0 0">' + esc(a.role || "Redes y comunidad") + '</p></div></div>' +
          '<div class="redes-detail-block"><strong>Estado actual</strong><p><span class="mvo-status-tag ' + state.cls + '">' + state.label + '</span></p></div>' +
          '<div class="redes-detail-block"><strong>Descripción del puesto</strong><p>' + esc(description) + '</p></div>' +
          (lastError ? '<div class="redes-detail-block"><strong>Incidencia detectada</strong><p style="color:#ff9eae">' + esc(lastError.last_error) + '</p></div>' : '') +
          '<div class="redes-detail-block"><strong>Actividad registrada</strong><p>' + related.length + ' trabajos asociados a este empleado.</p></div></div>';
        document.getElementById("redesBack").onclick = renderEmployeeCards;
      };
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
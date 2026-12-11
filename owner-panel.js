/* My Virtual Office — informes e incidencias integrados en la pestaña Redes existente */
(() => {
  const view = document.getElementById("redes");
  const host = view?.querySelector(".redes-team-panel");
  if (!view || !host || document.getElementById("redesReportsPanel")) return;

  const panel = document.createElement("div");
  panel.className = "panel";
  panel.id = "redesReportsPanel";
  panel.style.marginTop = "14px";
  panel.innerHTML = '<div class="sectionhead"><h3>Informes recibidos</h3><span class="muted">Redes · Instagram</span></div><div id="redesReportFiles" class="tasklist"><p class="muted">Inicia sesión para consultar los informes.</p></div><div id="redesIncidentsPanel" style="display:none;margin-top:16px"><div class="sectionhead"><h3>Incidencias</h3><span class="muted">Requieren atención</span></div><div id="redesIncidents" class="tasklist"></div></div><p class="muted" id="redesStatus" role="status" style="margin-top:10px"></p>';
  host.appendChild(panel);

  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const when = value => {
    if (!value) return "Fecha no disponible";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? esc(value) : d.toLocaleString("es-ES");
  };
  const article = (title, detail, meta) =>
    '<article class="task"><div style="min-width:0;flex:1"><span class="mvo-status-tag mvo-status-error">🟡🟥 INCIDENCIA</span><strong>' +
    esc(title) + '</strong><small>' + esc(detail) + '</small><small>' + esc(meta) + '</small></div></article>';

  const style = document.createElement("style");
  style.textContent = '.mvo-status-tag{display:inline-flex;align-items:center;width:max-content;max-width:100%;margin:0 0 7px;padding:4px 8px;border-radius:999px;font-size:10px;font-weight:800;border:1px solid #b45c4a;color:#ffe49a;background:linear-gradient(110deg,#493b19 0 49%,#51202c 51% 100%)}';
  document.head.appendChild(style);

  let loading = false;
  async function loadReportsAndIncidents() {
    const status = document.getElementById("redesStatus");
    if (loading || !status) return;
    if (!window.MVOBackend || !MVOBackend.status().configured) {
      status.textContent = "Conecta e inicia sesión para consultar los informes de Redes.";
      return;
    }
    loading = true;
    status.textContent = "Consultando informes e incidencias…";
    try {
      const [tasks, deliverables] = await Promise.all([
        MVOBackend.list("tasks", 100),
        MVOBackend.list("deliverables", 100)
      ]);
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
        article(t.title || "Incidencia en Redes", t.description || "La tarea está bloqueada o ha fallado.", "Estado: " + t.status + " · " + when(t.updated_at || t.created_at))
      ).join("");
      status.textContent = "Informes e incidencias consultados: " + new Date().toLocaleString("es-ES") + ".";
    } catch (error) {
      status.textContent = "No se pudieron cargar los informes: " + (error.message || String(error));
    } finally {
      loading = false;
    }
  }

  document.querySelectorAll(".tab").forEach(button => button.addEventListener("click", () => {
    if (button.dataset.tab === "redes") loadReportsAndIncidents();
  }));
  window.addEventListener("mvo:session-ready", loadReportsAndIncidents);
  if (document.body.classList.contains("redes-active")) loadReportsAndIncidents();
})();
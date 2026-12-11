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


  const reportsTab = document.createElement("button");
  reportsTab.className = "tab";
  reportsTab.id = "ownerReportsTab";
  reportsTab.dataset.tab = "ownerReportsFolder";
  reportsTab.textContent = "Mi carpeta de informes";
  tabs.appendChild(reportsTab);

  const reportsView = document.createElement("section");
  reportsView.id = "ownerReportsFolder";
  reportsView.className = "view hidden";
  reportsView.innerHTML = `
    <div class="panel">
      <div class="sectionhead"><div><h3>Mi carpeta de informes</h3><small class="muted">Espacio privado para los informes que solicitas y sus entregas. Separado de tu panel de decisiones e incidencias.</small></div><button class="primary" id="ownerReportsRefresh">Actualizar informes</button></div>
      <div class="notice">El informe de crecimiento de @lapandillademedianoche debe distinguir datos comprobados, hipótesis y datos no disponibles. No se inventarán métricas ni resultados.</div>
      <div class="panel" style="margin-top:12px"><div class="sectionhead"><div><h3>Metricool · crecimiento de Instagram</h3><small class="muted">Lectura directa de estadísticas y mejores horarios. Solo consulta; no publica ni programa.</small></div><button class="primary" id="ownerMetricoolRefresh" type="button">Actualizar métricas</button></div><div id="ownerMetricoolData"><p class="muted">Pulsa «Actualizar métricas» para consultar los últimos 7 días.</p></div><p class="muted" id="ownerMetricoolStatus" role="status">Conexión Metricool disponible para consultas de solo lectura.</p></div>
      <div class="panel" style="margin-top:12px"><h3>Qué debe incluir el informe de crecimiento</h3>
        <ul class="muted">
          <li>Acciones realizadas y horarios; separar actividad ejecutada de trabajo interno.</li>
          <li>Aprendizajes verificables y evolución/mejoras del agente.</li>
          <li>Seguidores, alcance, visualizaciones e interacciones comparados con la línea base, con periodo y cifras.</li>
          <li>Ventas KDP, diferenciando cero ventas de datos no disponibles.</li>
          <li>Análisis de competencia, límites de acceso y fuentes consultadas.</li>
          <li>Metricool y registros de My Virtual Office cuando estén realmente accesibles.</li>
          <li>Experimentos, sugerencias priorizadas y próximos pasos.</li>
          <li>Evidencias, fechas, métricas ausentes y conexiones/permisos necesarios.</li>
        </ul>
      </div>
      <div class="panel" style="margin-top:12px"><h3>Informes solicitados y estado</h3><div id="ownerReportRequests" class="tasklist"><p class="muted">Inicia sesión y pulsa «Actualizar informes».</p></div></div>
      <div class="panel" style="margin-top:12px"><h3>Informes y documentos recibidos</h3><div id="ownerReportFiles" class="tasklist"><p class="muted">Todavía no se han cargado informes.</p></div></div>
      <p class="muted" id="ownerReportsStatus" role="status" style="margin-top:12px">Los informes aparecerán aquí cuando se entreguen en My Virtual Office.</p>
    </div>`;
  document.querySelector("main.shell").appendChild(reportsView);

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
      <div class="panel" style="margin-top:12px"><h3>1 · Revisiones y entregables</h3><p class="muted">Contenido y tareas que requieren tu revisión. Los informes solicitados se guardan aparte en «Mi carpeta de informes».</p><div id="ownerReports" class="tasklist"><p class="muted">Inicia sesión y pulsa Actualizar.</p></div></div>
      <div class="panel" style="margin-top:12px"><h3>2 · Decisiones y aprobaciones</h3><p class="muted">Solicitudes que requieren una decisión tuya antes de continuar.</p><div id="ownerApprovals" class="tasklist"><p class="muted">Sin datos cargados.</p></div></div>
      <div class="panel" style="margin-top:12px"><h3>3 · Fallos y automatizaciones detenidas</h3><p class="muted">Errores de ejecución, reintentos agotados y tareas bloqueadas.</p><div id="ownerFailures" class="tasklist"><p class="muted">Sin datos cargados.</p></div></div>
      <div class="panel" style="margin-top:12px"><h3>4 · Automatizaciones y trabajos</h3><p class="muted">Verificación de ejecución: verde si funciona, amarillo/rojo si se detuvo por error.</p><div id="ownerAutomations" class="tasklist"><p class="muted">Sin datos cargados.</p></div></div><div class="panel" style="margin-top:12px"><h3>5 · Actividad reciente</h3><div id="ownerActivity" class="tasklist"><p class="muted">Sin datos cargados.</p></div></div>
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
  const style = document.createElement("style");
  style.textContent = `
    .mvo-status-tag{display:inline-flex;align-items:center;gap:5px;width:max-content;max-width:100%;margin:0 0 7px;padding:4px 8px;border-radius:999px;font-size:10px;font-weight:800;letter-spacing:.03em;border:1px solid transparent}
    .mvo-status-green{color:#b8ffd0;background:#123b2b;border-color:#287c50}
    .mvo-status-yellow{color:#ffe49a;background:#453719;border-color:#a47b27}
    .mvo-status-error{color:#ffe49a;background:linear-gradient(110deg,#493b19 0 49%,#51202c 51% 100%);border-color:#b45c4a}
  `;
  document.head.appendChild(style);
  function statusTag(state) {
    const map = {
      green: ["mvo-status-green", "🟢 CORRECTO"],
      yellow: ["mvo-status-yellow", "🟡 REQUIERE TU REVISIÓN"],
      error: ["mvo-status-error", "🟡🟥 ERROR / DETENIDO"]
    };
    const [cls,label] = map[state] || map.green;
    return '<span class="mvo-status-tag ' + cls + '">' + label + '</span>';
  }
  function item(title, detail, meta, state = "green") {
    return `<article class="task"><div style="min-width:0;flex:1">${statusTag(state)}<strong>${esc(title)}</strong><small>${esc(detail)}</small><small>${esc(meta)}</small></div></article>`;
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
      const reportTaskIds = new Set(tasks.filter(t => /informe|auditor[ií]a|crecimiento|reporte/i.test(t.title || "")).map(t => t.id));
      const taskById = new Map(tasks.map(t => [t.id,t]));
      const publicationTaskIds = new Set(deliverables.filter(d => d.metadata?.publication_asset === true).map(d => d.task_id));
      const reports = deliverables.filter(x => ["draft","in_review"].includes(x.status) && !reportTaskIds.has(x.task_id) && x.deliverable_type !== "report" && x.metadata?.report !== true && x.metadata?.category !== "report" && !(taskById.get(x.task_id)?.department_id === "redes-comunidad" && x.metadata?.publication_asset !== true)).map(x => ({title:x.title, detail:x.metadata?.content || x.metadata?.summary || "Entregable pendiente de revisión.", meta:"Entregable · "+x.status+" · "+when(x.created_at),state:"yellow"}));
      const reviewTasks = tasks.filter(x => x.status === "review" && !reportTaskIds.has(x.id) && (x.department_id !== "redes-comunidad" || publicationTaskIds.has(x.id))).map(x => ({title:x.title, detail:x.description || "El empleado ha enviado esta tarea a revisión.", meta:"Tarea · En revisión · "+when(x.updated_at || x.created_at),state:"yellow"}));
      const reviewItems = [...reports, ...reviewTasks];
      const pending = approvals.filter(x => x.status === "pending" && (x.category !== "publication" || x.payload?.publication_asset === true || x.payload?.approval_scope === "publish_this_exact_book_version"));
      const failedJobs = jobs.filter(x => x.status === "failed");
      const blockedTasks = tasks.filter(x => x.status === "blocked");
      const failures = [...failedJobs.map(x => ({title:"Trabajo automático fallido",detail:x.last_error || "El ejecutor registró un fallo sin mensaje.",meta:"Intentos: "+x.attempts+"/"+x.max_attempts+" · "+when(x.updated_at)})), ...blockedTasks.map(x => ({title:"Tarea bloqueada: "+x.title,detail:x.description || "Necesita diagnóstico.",meta:"Departamento: "+x.department_id+" · "+when(x.updated_at)}))];
      document.getElementById("ownerPendingCount").textContent = reviewItems.length;
      document.getElementById("ownerApprovalCount").textContent = pending.length;
      document.getElementById("ownerErrorCount").textContent = failures.length;
      document.getElementById("ownerReports").innerHTML = reviewItems.length ? reviewItems.map(x => item(x.title, x.detail, x.meta, x.state || "yellow")).join("") : '<p class="muted">No hay informes, entregables ni tareas pendientes de revisión.</p>';
      document.getElementById("ownerApprovals").innerHTML = pending.length ? pending.map(x => item(x.title, x.description, "Tipo: "+x.category+" · "+when(x.created_at), "yellow")).join("") : '<p class="muted">No hay decisiones pendientes.</p>';
      document.getElementById("ownerFailures").innerHTML = failures.length ? failures.map(x => item(x.title,x.detail,x.meta,"error")).join("") : '<p class="muted">No hay fallos ni tareas bloqueadas registrados.</p>';
      const automationItems = jobs.slice(0,30).map(x => { const failed = x.status === "failed" || x.status === "blocked"; const needsReview = x.status === "review" || x.status === "awaiting_approval"; return item("Trabajo: " + (x.job_type || x.type || x.id), x.last_error || ("Estado registrado: " + x.status), "Actualizado: " + when(x.updated_at), failed ? "error" : needsReview ? "yellow" : "green"); });
      document.getElementById("ownerAutomations").innerHTML = automationItems.length ? automationItems.join("") : '<p class="muted">No hay trabajos automáticos registrados.</p>';
      document.getElementById("ownerActivity").innerHTML = activity.length ? activity.slice(0,15).map(x => { const raw = String(x.action || "") + " " + JSON.stringify(x.details || {}); const failed = /fail|error|bloque|detenid/i.test(raw); const review = /review|revisi[oó]n|aprobaci[oó]n|pending|pendiente/i.test(raw); return item(x.action, x.details ? JSON.stringify(x.details) : x.entity_type || "Actividad registrada", when(x.created_at), failed ? "error" : review ? "yellow" : "green"); }).join("") : '<p class="muted">Todavía no hay actividad registrada.</p>';
      status.textContent = "Actualizado: "+new Date().toLocaleString("es-ES")+". Los datos proceden de tu cuenta de My Virtual Office.";
    } catch (error) {
      status.textContent = "No se pudo cargar la bandeja: "+(error.message || String(error));
    } finally { button.disabled = false; }
  }

  async function refreshMetricoolAnalytics() {
    const button = document.getElementById("ownerMetricoolRefresh");
    const status = document.getElementById("ownerMetricoolStatus");
    const host = document.getElementById("ownerMetricoolData");
    if (!window.MVOBackend || !MVOBackend.status().configured) { status.textContent = "Conecta Supabase e inicia sesión para consultar Metricool."; return; }
    button.disabled = true;
    status.textContent = "Consultando estadísticas reales de Instagram en Metricool…";
    host.innerHTML = '<p class="muted">Obteniendo datos del periodo…</p>';
    try {
      const to = new Date();
      const from = new Date(to.getTime() - 7 * 86400000);
      const result = await MVOBackend.metricoolAction("analytics", { from: from.toISOString(), to: to.toISOString() });
      const payload = typeof result.analytics === "string" ? JSON.parse(result.analytics) : result.analytics;
      const rows = Array.isArray(payload?.rows) ? payload.rows : [];
      const ids = result.metrics || ["IGEV01","IGEV05","IGEV06","IGEV37","IGEV38","IGEV43","IGEV44","IGEV22","IGEV23","IGEV16","IGEV04"];
      const labels = {IGEV01:"Seguidores",IGEV05:"Visualizaciones",IGEV06:"Alcance",IGEV37:"Contenido total",IGEV38:"Interacciones",IGEV43:"Seguidores ganados",IGEV44:"Seguidores perdidos",IGEV22:"Reels",IGEV23:"Visualizaciones de reels",IGEV16:"Historias",IGEV04:"Posts del feed"};
      const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
      const dateValue = row => String(row[ids.length] ?? "");
      const sortedRows = rows.slice().sort((a,b) => dateValue(a).localeCompare(dateValue(b)));
      const sum = id => sortedRows.reduce((a,row) => a + num(row[ids.indexOf(id)]), 0);
      const latest = id => { for (let i=sortedRows.length-1;i>=0;i--) if (sortedRows[i][ids.indexOf(id)] !== null && sortedRows[i][ids.indexOf(id)] !== undefined) return num(sortedRows[i][ids.indexOf(id)]); return null; };
      const cards = [["Seguidores actuales",latest("IGEV01")],["Visualizaciones",sum("IGEV05")],["Alcance",sum("IGEV06")],["Interacciones",sum("IGEV38")],["Seguidores ganados",sum("IGEV43")],["Seguidores perdidos",sum("IGEV44")],["Contenido total",sum("IGEV37")],["Reels publicados",sum("IGEV22")]];
      const fmt = v => v === null ? "—" : Math.round(v).toLocaleString("es-ES");
      const cardsHtml = '<div class="stats" style="grid-template-columns:repeat(2,minmax(0,1fr))">' + cards.map(([label,value]) => '<div class="stat"><b style="font-size:20px">' + fmt(value) + '</b><span>' + esc(label) + '</span></div>').join("") + '</div>';
      const tableRows = sortedRows.map(row => { const rawDate=String(row[ids.length] ?? ""); const date=/^\\d{8}$/.test(rawDate)?rawDate.slice(6,8)+"/"+rawDate.slice(4,6)+"/"+rawDate.slice(0,4):rawDate; return '<tr><td>'+esc(date)+'</td>'+ids.map(id=>'<td style="text-align:right">'+(row[ids.indexOf(id)]==null?"—":fmt(num(row[ids.indexOf(id)])))+'</td>').join("")+'</tr>'; }).join("");
      const table = rows.length ? '<details style="overflow:auto;margin-top:10px"><summary style="cursor:pointer">Ver desglose diario</summary><div style="overflow:auto"><table style="border-collapse:collapse;min-width:760px;font-size:11px"><thead><tr><th>Fecha</th>'+ids.map(id=>'<th>'+esc(labels[id]||id)+'</th>').join("")+'</tr></thead><tbody>'+tableRows+'</tbody></table></div></details>' : '<p class="muted">Metricool no ha devuelto filas para este periodo. No se interpreta como cero actividad.</p>';
      const best = result.best_times?.unavailable ? '<p class="muted">Mejores horarios: no disponibles en esta consulta.</p>' : '<details style="margin-top:8px"><summary style="cursor:pointer">Consultar mejores horarios</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px">'+esc(JSON.stringify(result.best_times,null,2))+'</pre></details>';
      host.innerHTML = cardsHtml + table + best;
      status.textContent = "Datos recibidos de Metricool · " + new Date(result.to).toLocaleString("es-ES") + " · " + (result.brand?.name||"Instagram") + ". Solo lectura; no se ha publicado ni programado nada.";
    } catch (error) { host.innerHTML = '<p class="muted">No se han podido recuperar las estadísticas.</p>'; status.textContent = "🟡🟥 Error de consulta: " + (error.message || String(error)); }
    finally { button.disabled = false; }
  }
  async function refreshReports() {
    const status = document.getElementById("ownerReportsStatus");
    const button = document.getElementById("ownerReportsRefresh");
    if (!window.MVOBackend || !window.MVOBackend.status().configured) {
      status.textContent = "Conecta Supabase e inicia sesión para consultar tu carpeta.";
      return;
    }
    button.disabled = true;
    status.textContent = "Buscando solicitudes e informes entregados…";
    try {
      const [tasks, deliverables] = await Promise.all([
        MVOBackend.list("tasks", 100),
        MVOBackend.list("deliverables", 100)
      ]);
      const reportTasks = tasks.filter(t => /informe|auditor[ií]a|crecimiento|reporte/i.test(t.title || ""));
      const reportTaskIds = new Set(reportTasks.map(t => t.id));
      const reportFiles = deliverables.filter(d =>
        reportTaskIds.has(d.task_id) ||
        d.deliverable_type === "report" ||
        d.metadata?.report === true ||
        d.metadata?.category === "report"
      );
      const taskById = new Map(reportTasks.map(t => [t.id, t]));
      const requestHtml = reportTasks.length ? reportTasks.map(t => {
        const linked = reportFiles.filter(d => d.task_id === t.id);
        const state = linked.length ? "Informe entregado · pendiente de tu revisión" : (t.status === "done" ? "Trabajo completado · falta adjuntar informe" : "En proceso / pendiente de entrega");
        const visual = linked.length ? "yellow" : (t.status === "blocked" || t.status === "failed" ? "error" : "green");
        return item(t.title, t.description || "Solicitud de informe registrada.", "Estado: " + state + " · Tarea: " + t.status + " · " + when(t.updated_at || t.created_at), visual);
      }).join("") : '<p class="muted">No hay solicitudes de informes registradas.</p>';
      const filesHtml = reportFiles.length ? reportFiles.map(d => {
        const task = taskById.get(d.task_id);
        const body = d.metadata?.content || d.metadata?.summary || d.metadata?.report_text || d.metadata?.body || "El documento está registrado, pero no contiene texto legible en los campos consultados.";
        const safeBody = esc(body);
        return '<article class="task"><div style="min-width:0;flex:1">' + statusTag("yellow") + '<strong>' + esc(d.title) + '</strong><small>' + esc(task?.title || "Informe") + ' · ' + esc(d.status) + ' · ' + esc(when(d.created_at)) + '</small><details style="margin-top:8px"><summary style="cursor:pointer;color:var(--cyan)">Abrir informe</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px;color:var(--ink)">' + safeBody + '</div></details></div></article>';
      }).join("") : '<p class="muted">Todavía no hay informes entregados. Las solicitudes aparecerán arriba y el documento se añadirá aquí cuando el agente lo guarde como entregable.</p>';
      document.getElementById("ownerReportRequests").innerHTML = requestHtml;
      document.getElementById("ownerReportFiles").innerHTML = filesHtml;
      status.textContent = "Carpeta actualizada: " + new Date().toLocaleString("es-ES") + ". Solicitudes: " + reportTasks.length + " · documentos: " + reportFiles.length + ".";
    } catch (error) {
      status.textContent = "No se pudo cargar la carpeta: " + (error.message || String(error));
    } finally { button.disabled = false; }
  }

  reportsTab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === reportsTab));
    document.querySelectorAll(".view").forEach(x => x.classList.toggle("hidden", x === reportsView));
    refreshReports();
  });
  document.getElementById("ownerReportsRefresh").addEventListener("click", refreshReports);
  document.getElementById("ownerMetricoolRefresh").addEventListener("click", refreshMetricoolAnalytics);
  window.addEventListener("mvo:session-ready", refreshReports);

  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === tab));
    document.querySelectorAll(".view").forEach(x => x.classList.toggle("hidden", x === view));
    refresh();
  });
  document.getElementById("ownerInboxRefresh").addEventListener("click", refresh);
  window.addEventListener("mvo:session-ready", refresh);
})();
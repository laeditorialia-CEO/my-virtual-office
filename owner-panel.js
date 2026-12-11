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
      <div class="sectionhead"><div><h3>Redes · Instagram</h3><small class="muted">@lapandillademedianoche · Informes e incidencias que requieren tu atención.</small></div><button class="primary" id="redesRefresh" type="button">Actualizar informes</button></div>
      <div class="panel" style="margin-top:12px">
        <div class="sectionhead"><div><h3>Metricool · crecimiento</h3><small class="muted">Estadísticas reales en modo consulta. No publica ni programa.</small></div><button class="primary" id="redesMetricoolRefresh" type="button">Actualizar métricas</button></div>
        <div id="redesMetricoolData"><p class="muted">Pulsa «Actualizar métricas» para consultar los últimos 7 días.</p></div>
        <p class="muted" id="redesMetricoolStatus" role="status">Las métricas aparecerán cuando se solicite la consulta.</p>
      </div>
      <div class="panel" style="margin-top:12px">
        <div class="sectionhead"><div><h3>Informes solicitados</h3><small class="muted">Seguimiento de los informes del departamento de Redes.</small></div></div>
        <div id="redesReportRequests" class="tasklist"><p class="muted">Inicia sesión para consultar los informes.</p></div>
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
    const button = document.getElementById("redesRefresh");
    if (!window.MVOBackend || !MVOBackend.status().configured) {
      status.textContent = "Conecta Supabase e inicia sesión para consultar los informes.";
      return;
    }
    button.disabled = true;
    status.textContent = "Consultando informes e incidencias de Redes…";
    try {
      const [tasks, deliverables] = await Promise.all([
        MVOBackend.list("tasks", 100),
        MVOBackend.list("deliverables", 100)
      ]);
      const socialTasks = tasks.filter(t => t.department_id === "redes-comunidad");
      const socialTaskIds = new Set(socialTasks.map(t => t.id));
      const reportTasks = socialTasks.filter(t => /informe|auditor[ií]a|crecimiento|reporte/i.test(t.title || "") || t.metadata?.report === true);
      const reportTaskIds = new Set(reportTasks.map(t => t.id));
      const reportFiles = deliverables.filter(d =>
        (d.task_id && reportTaskIds.has(d.task_id)) ||
        (socialTaskIds.has(d.task_id) && (d.deliverable_type === "report" || d.metadata?.report === true || d.metadata?.category === "report"))
      );
      const taskById = new Map(socialTasks.map(t => [t.id,t]));
      document.getElementById("redesReportRequests").innerHTML = reportTasks.length
        ? reportTasks.map(t => {
            const linked = reportFiles.some(d => d.task_id === t.id);
            const state = linked ? "Informe entregado" : (t.status === "blocked" || t.status === "failed" ? "Bloqueado; revisar incidencia abajo" : "Pendiente de entrega");
            return article(t.title, t.description || "Solicitud de informe registrada.", state + " · " + when(t.updated_at || t.created_at));
          }).join("")
        : '<p class="muted">Todavía no hay informes solicitados registrados.</p>';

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
    } finally { button.disabled = false; }
  }

  async function refreshMetricool() {
    const button = document.getElementById("redesMetricoolRefresh");
    const status = document.getElementById("redesMetricoolStatus");
    const host = document.getElementById("redesMetricoolData");
    if (!window.MVOBackend || !MVOBackend.status().configured) {
      status.textContent = "Conecta Supabase e inicia sesión para consultar Metricool.";
      return;
    }
    button.disabled = true;
    status.textContent = "Consultando estadísticas reales de Instagram…";
    host.innerHTML = '<p class="muted">Obteniendo datos del periodo…</p>';
    try {
      const to = new Date();
      const from = new Date(to.getTime() - 7 * 86400000);
      const result = await MVOBackend.metricoolAction("analytics", {from:from.toISOString(),to:to.toISOString()});
      const payload = typeof result.analytics === "string" ? JSON.parse(result.analytics) : result.analytics;
      const rows = Array.isArray(payload?.rows) ? payload.rows : [];
      const ids = result.metrics || ["IGEV01","IGEV05","IGEV06","IGEV37","IGEV38","IGEV43","IGEV44","IGEV22","IGEV23","IGEV16","IGEV04"];
      const labels = {IGEV01:"Seguidores",IGEV05:"Visualizaciones",IGEV06:"Alcance",IGEV37:"Contenido total",IGEV38:"Interacciones",IGEV43:"Seguidores ganados",IGEV44:"Seguidores perdidos",IGEV22:"Reels",IGEV23:"Visualizaciones de reels",IGEV16:"Historias",IGEV04:"Posts del feed"};
      const num = v => {const n=Number(v);return Number.isFinite(n)?n:0;};
      const sorted = rows.slice().sort((a,b)=>String(a[ids.length]??"").localeCompare(String(b[ids.length]??"")));
      const sum = id => sorted.reduce((a,row)=>a+num(row[ids.indexOf(id)]),0);
      const latest = id => {for(let i=sorted.length-1;i>=0;i--) if(sorted[i][ids.indexOf(id)]!=null) return num(sorted[i][ids.indexOf(id)]);return null;};
      const cards = [["Seguidores actuales",latest("IGEV01")],["Visualizaciones",sum("IGEV05")],["Alcance",sum("IGEV06")],["Interacciones",sum("IGEV38")],["Seguidores ganados",sum("IGEV43")],["Seguidores perdidos",sum("IGEV44")],["Contenido total",sum("IGEV37")],["Reels publicados",sum("IGEV22")]];
      const fmt = v => v===null ? "—" : Math.round(v).toLocaleString("es-ES");
      const cardsHtml = '<div class="stats" style="grid-template-columns:repeat(2,minmax(0,1fr))">'+cards.map(([l,v])=>'<div class="stat"><b style="font-size:20px">'+fmt(v)+'</b><span>'+esc(l)+'</span></div>').join("")+'</div>';
      const tableRows = sorted.map(row => {
        const raw=String(row[ids.length]??"");
        const date=/^\d{8}$/.test(raw)?raw.slice(6,8)+"/"+raw.slice(4,6)+"/"+raw.slice(0,4):raw;
        return '<tr><td>'+esc(date)+'</td>'+ids.map(id=>'<td style="text-align:right">'+(row[ids.indexOf(id)]==null?"—":fmt(num(row[ids.indexOf(id)])))+'</td>').join("")+'</tr>';
      }).join("");
      const table = rows.length ? '<details style="overflow:auto;margin-top:10px"><summary style="cursor:pointer">Ver desglose diario</summary><div style="overflow:auto"><table style="border-collapse:collapse;min-width:760px;font-size:11px"><thead><tr><th>Fecha</th>'+ids.map(id=>'<th>'+esc(labels[id]||id)+'</th>').join("")+'</tr></thead><tbody>'+tableRows+'</tbody></table></div></details>' : '<p class="muted">Metricool no ha devuelto filas para este periodo; no se interpreta como cero actividad.</p>';
      host.innerHTML = cardsHtml + table;
      status.textContent = "Datos recibidos de Metricool · " + (result.brand?.name || "Instagram") + " · " + new Date(result.to || to).toLocaleString("es-ES") + ". Solo consulta.";
    } catch (error) {
      host.innerHTML = '<p class="muted">No se han podido recuperar las estadísticas.</p>';
      status.textContent = "🟡🟥 Error de consulta: " + (error.message || String(error));
    } finally { button.disabled = false; }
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
  document.getElementById("redesRefresh").addEventListener("click", loadReportsAndIncidents);
  document.getElementById("redesMetricoolRefresh").addEventListener("click", refreshMetricool);
  window.addEventListener("mvo:session-ready", loadReportsAndIncidents);
})();
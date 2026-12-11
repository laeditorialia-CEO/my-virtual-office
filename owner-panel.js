/* Vista simplificada: Redes de Instagram */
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
  view.className = "view";
  view.innerHTML = `
    <div class="redes-simple">
      <header class="redes-heading">
        <div class="redes-mark">R</div>
        <div><h1>Redes</h1><p>@lapandillademedianoche</p></div>
      </header>
      <section class="redes-section">
        <h2>Informes</h2>
        <div id="redesReportFiles"><p class="redes-muted">Cargando informes…</p></div>
      </section>
      <section class="redes-section" id="redesIncidentsPanel" hidden>
        <h2>Necesita tu atención</h2>
        <div id="redesIncidents"></div>
      </section>
      <p class="redes-status" id="redesStatus" role="status"></p>
    </div>`;
  shell.appendChild(view);

  const style = document.createElement("style");
  style.textContent = `
    body.mvo-redes-view {background:#0b1530!important;color:#eef4ff!important}
    body.mvo-redes-view .top,body.mvo-redes-view .hero,body.mvo-redes-view .stats,
    body.mvo-redes-view .tabs,body.mvo-redes-view .view:not(#redesView),
    body.mvo-redes-view .foot {display:none!important}
    body.mvo-redes-view .shell {max-width:760px!important;min-height:100vh;padding:22px 16px 40px!important}
    body.mvo-redes-view #redesView {display:block!important}
    .redes-simple{max-width:620px;margin:0 auto}
    .redes-heading{display:flex;align-items:center;gap:13px;padding:8px 0 24px}
    .redes-mark{width:48px;height:48px;border-radius:14px;background:#173b68;border:1px solid #3972ad;color:#91ceff;display:grid;place-items:center;font-size:23px;font-weight:800}
    .redes-heading h1{font-size:25px;line-height:1.15;margin:0;color:#f4f7ff}
    .redes-heading p{margin:5px 0 0;color:#a9bad8;font-size:13px}
    .redes-section{background:#111f3d;border:1px solid #29436d;border-radius:15px;padding:16px;margin:0 0 13px}
    .redes-section h2{font-size:16px;margin:0 0 12px;color:#f4f7ff}
    .redes-item{padding:13px 0;border-top:1px solid #29436d}
    .redes-item:first-child{border-top:0;padding-top:0}
    .redes-item strong{display:block;font-size:14px;color:#f4f7ff}
    .redes-item small{display:block;color:#a9bad8;font-size:12px;margin-top:5px}
    .redes-item details{margin-top:9px}
    .redes-item summary{color:#72c4ff;font-size:13px;cursor:pointer;font-weight:650}
    .redes-item .redes-body{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:10px;color:#e3eaff;font-size:13px;line-height:1.6}
    .redes-muted,.redes-status{color:#a9bad8;font-size:13px;margin:0}
    .redes-alert{border-left:3px solid #ffd477;padding:10px 12px;background:#302b20;border-radius:7px;margin-top:8px}
    .redes-alert strong{color:#ffe3a2}
    .redes-alert small{color:#e0c98e}
    @media(max-width:480px){body.mvo-redes-view .shell{padding:16px 12px 30px!important}.redes-section{padding:14px}.redes-heading h1{font-size:23px}}
  `;
  document.head.appendChild(style);

  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const when = value => {
    if (!value) return "Fecha no disponible";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? esc(value) : d.toLocaleString("es-ES");
  };

  async function loadReportsAndIncidents() {
    const status = document.getElementById("redesStatus");
    const reportBox = document.getElementById("redesReportFiles");
    if (!window.MVOBackend || !MVOBackend.status().configured) {
      reportBox.innerHTML = '<p class="redes-muted">Los informes no están disponibles: falta conectar la oficina.</p>';
      status.textContent = "";
      return;
    }
    status.textContent = "Actualizando…";
    try {
      const [tasks, deliverables] = await Promise.all([
        MVOBackend.list("tasks", 100),
        MVOBackend.list("deliverables", 100)
      ]);
      const socialTasks = tasks.filter(t => t.department_id === "redes-comunidad");
      const socialTaskIds = new Set(socialTasks.map(t => t.id));
      const reports = deliverables.filter(d =>
        socialTaskIds.has(d.task_id) && (d.deliverable_type === "report" || d.metadata?.report === true || d.metadata?.category === "report")
      ).sort((a,b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

      reportBox.innerHTML = reports.length ? reports.map(d => {
        const body = d.metadata?.content || d.metadata?.summary || d.metadata?.report_text || d.metadata?.body || "";
        return '<article class="redes-item"><strong>' + esc(d.title || "Informe de Redes") + '</strong><small>' + esc(when(d.created_at)) + '</small>' +
          (body ? '<details><summary>Leer informe</summary><div class="redes-body">' + esc(body) + '</div></details>' : '<small>El contenido del informe no está disponible.</small>') +
          '</article>';
      }).join("") : '<p class="redes-muted">Aún no hay informes recibidos.</p>';

      const incidents = socialTasks.filter(t => ["blocked","failed"].includes(String(t.status || "").toLowerCase()));
      const incidentPanel = document.getElementById("redesIncidentsPanel");
      incidentPanel.hidden = incidents.length === 0;
      document.getElementById("redesIncidents").innerHTML = incidents.map(t =>
        '<div class="redes-alert"><strong>' + esc(t.title || "Incidencia") + '</strong><small>' +
        esc(t.description || "Una tarea está detenida y necesita revisión.") + ' · ' + esc(t.status) + '</small></div>'
      ).join("");
      status.textContent = "Actualizado " + new Date().toLocaleTimeString("es-ES", {hour:"2-digit",minute:"2-digit"});
    } catch (error) {
      reportBox.innerHTML = '<p class="redes-muted">No se han podido cargar los informes. Comprueba la conexión.</p>';
      status.textContent = "";
    }
  }

  function showRedes() {
    document.body.classList.add("mvo-redes-view");
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === tab));
    document.querySelectorAll(".view").forEach(x => x.classList.toggle("hidden", x !== view));
    loadReportsAndIncidents();
  }
  tab.addEventListener("click", showRedes);
  // Espera a que index.html configure Supabase antes de consultar los informes.
  // El listener de inicialización principal se registró antes que este script.
  // No abrir Redes automáticamente: la oficina debe iniciar en Inicio.
  // La vista Redes se abre únicamente cuando el usuario pulsa su pestaña.
  window.addEventListener("mvo:session-ready", loadReportsAndIncidents);
})();
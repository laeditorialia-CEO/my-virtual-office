/* Metricool status and live verification inside My Virtual Office. */
(() => {
  const setup = document.getElementById("setup");
  const anchor = document.getElementById("connectInstagram");
  if (!setup || !anchor || document.getElementById("connectMetricool")) return;

  const card = document.createElement("div");
  card.className = "panel";
  card.style.marginTop = "14px";
  card.innerHTML = '<div class="sectionhead"><div><h3>5 · Metricool</h3><small class="muted">Estado real de la autorización y comprobación de la conexión.</small></div><span class="pill" id="metricoolState">COMPROBANDO…</span></div><div class="setup-actions"><button class="primary" id="connectMetricool" type="button">Conectar / reconectar</button><button class="secondary" id="verifyMetricool" type="button">Verificar conexión</button><button class="secondary" id="refreshMetricool" type="button">Actualizar estado</button></div><p class="muted" id="metricoolStatus" role="status" aria-live="polite">Consultando el estado guardado en My Virtual Office…</p>';
  const instagramCard = anchor.closest(".panel");
  if (instagramCard) instagramCard.insertAdjacentElement("afterend", card);
  else setup.querySelector(".panel").appendChild(card);

  const connect = document.getElementById("connectMetricool");
  const verify = document.getElementById("verifyMetricool");
  const refreshButton = document.getElementById("refreshMetricool");
  const state = document.getElementById("metricoolState");
  const message = document.getElementById("metricoolStatus");
  let checking = false;

  function paint(status, label) {
    state.textContent = label;
    state.style.color = status === "ok" ? "#16834a" : status === "error" ? "#b42336" : "#9a6700";
  }

  async function refresh() {
    if (checking) return;
    checking = true;
    try {
      const r = await window.MVOBackend.metricoolAction("status");
      if (r.connected) {
        paint("ok", "AUTORIZADO");
        message.textContent = "Autorización OAuth guardada. Pulsa «Verificar conexión» para probar el acceso real a Metricool.";
        verify.disabled = false;
        connect.textContent = "Reconectar Metricool";
      } else {
        paint(r.status === "error" ? "error" : "pending", r.status === "error" ? "ERROR" : "PENDIENTE");
        message.textContent = r.last_error || "Todavía no hay autorización guardada. Conecta Metricool para continuar.";
        verify.disabled = true;
      }
    } catch (e) {
      paint("error", "NO VERIFICADO");
      message.textContent = e.message || String(e);
      verify.disabled = true;
    } finally {
      checking = false;
    }
  }

  connect.addEventListener("click", async () => {
    connect.disabled = true;
    message.textContent = "Preparando conexión segura con Metricool…";
    const popup = window.open("about:blank", "_blank");
    try {
      const r = await window.MVOBackend.metricoolAction("start");
      if (popup) popup.location.href = r.authorization_url;
      else window.location.assign(r.authorization_url);
      message.textContent = "Autoriza My Virtual Office en Metricool. Al volver a esta pestaña se actualizará el estado.";
    } catch (e) {
      if (popup) popup.close();
      message.textContent = e.message || String(e);
      paint("error", "ERROR");
    } finally {
      connect.disabled = false;
    }
  });

  verify.addEventListener("click", async () => {
    verify.disabled = true;
    message.textContent = "Comprobando el acceso real al servidor MCP de Metricool…";
    try {
      const r = await window.MVOBackend.metricoolAction("probe");
      paint("ok", "VERIFICADO");
      message.textContent = "Conexión operativa: " + r.tool_count + " herramientas disponibles. No se ha publicado ni programado nada.";
    } catch (e) {
      paint("error", "ERROR DE CONEXIÓN");
      message.textContent = (e.message || String(e)) + " No se ha publicado ni programado nada.";
    } finally {
      verify.disabled = false;
      await refresh();
    }
  });

  refreshButton.addEventListener("click", refresh);
  window.addEventListener("focus", refresh);
  window.addEventListener("pageshow", refresh);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
  });
  refresh();
  window.addEventListener("mvo:session-ready", refresh);
})();
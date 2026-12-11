/* Compact Metricool connection card inside Settings. */
(() => {
  const setup = document.getElementById("setup");
  const anchor = document.getElementById("connectInstagram");
  if (!setup || !anchor || document.getElementById("connectMetricool")) return;
  const card = document.createElement("div");
  card.className = "panel";
  card.style.marginTop = "14px";
  card.innerHTML = '<div class="sectionhead"><div><h3>5 · Conectar Metricool</h3><small class="muted">Vincula la cuenta para consultar estadísticas y planificador.</small></div><span class="pill" id="metricoolState">PENDIENTE</span></div><div class="setup-actions"><button class="primary" id="connectMetricool" type="button">Conectar Metricool</button><button class="secondary" id="verifyMetricool" type="button" hidden>Verificar conexión</button></div><p class="muted" id="metricoolStatus" role="status" aria-live="polite">Aún no está conectado. No se publicará nada al vincular la cuenta.</p>';
  const instagramCard = anchor.closest(".panel");
  if (instagramCard) instagramCard.insertAdjacentElement("afterend", card);
  else setup.querySelector(".panel").appendChild(card);
  const connect = document.getElementById("connectMetricool");
  const verify = document.getElementById("verifyMetricool");
  const state = document.getElementById("metricoolState");
  const message = document.getElementById("metricoolStatus");
  function paint(status, label) { state.textContent = label; state.style.color = status === "ok" ? "#8de0a9" : status === "error" ? "#ffb2a7" : ""; }
  async function refresh() {
    try {
      const r = await window.MVOBackend.metricoolAction("status");
      if (r.connected) { paint("ok", "CONECTADO"); message.textContent = "Metricool vinculado. Comprueba la conexión para habilitar las consultas."; verify.hidden = false; connect.textContent = "Volver a conectar"; }
      else { paint(r.status === "error" ? "error" : "pending", r.status === "error" ? "ERROR" : "PENDIENTE"); message.textContent = r.last_error || "Aún no está conectado. No se publicará nada al vincular la cuenta."; }
    } catch (e) { paint("error", "REVISAR"); message.textContent = e.message || String(e); }
  }
  connect.addEventListener("click", async () => {
    connect.disabled = true; message.textContent = "Preparando conexión segura con Metricool…";
    const popup = window.open("about:blank", "_blank");
    try {
      const r = await window.MVOBackend.metricoolAction("start");
      if (popup) popup.location.href = r.authorization_url;
      else window.location.assign(r.authorization_url);
      message.textContent = "Autoriza My Virtual Office en Metricool. Después vuelve a esta pantalla.";
    } catch (e) {
      if (popup) popup.close();
      message.textContent = e.message || String(e); paint("error", "ERROR");
    } finally { connect.disabled = false; }
  });
  verify.addEventListener("click", async () => {
    verify.disabled = true; message.textContent = "Comprobando conexión…";
    try {
      const r = await window.MVOBackend.metricoolAction("probe");
      paint("ok", "VERIFICADO");
      message.textContent = "Conexión comprobada. Se han detectado " + r.tool_count + " herramientas. No se ha publicado ni programado nada.";
    } catch (e) {
      paint("error", "ERROR");
      message.textContent = e.message || String(e);
    } finally { verify.disabled = false; }
  });
  refresh();
  window.addEventListener("mvo:session-ready", refresh);
})();
(() => {
  const API = "https://api.coinlore.net/api";
  const $ = id => document.getElementById(id);
  let assets = [];
  let tickers = [];
  let offset = 0;
  let busy = false;
  const money = value => {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 8 : 2 }) : "—";
  };
  const safe = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
  function render() {
    const q = ($("cryptoSearch")?.value || "").trim().toLowerCase();
    const matches = tickers.filter(x => !q || (x.name + " " + x.symbol).toLowerCase().includes(q));
    const known = new Set(tickers.map(x => String(x.id)));
    const directory = q ? assets.filter(x =>
      (x.name + " " + x.symbol).toLowerCase().includes(q) && !known.has(String(x.id))
    ).slice(0, 25) : [];
    const table = matches.length ? '<table class="market-table"><thead><tr><th>Activo</th><th>Precio USD</th><th>1 h</th><th>24 h</th><th>7 d</th><th>Volumen 24 h</th></tr></thead><tbody>' +
      matches.map(x => '<tr><td><strong>' + safe(x.symbol) + '</strong><br><span class="muted">' + safe(x.name) + '</span></td><td>$' + money(x.price_usd) +
      '</td><td class="' + (Number(x.percent_change_1h) >= 0 ? 'market-positive' : 'market-negative') + '">' + safe(x.percent_change_1h) + '%</td><td class="' +
      (Number(x.percent_change_24h) >= 0 ? 'market-positive' : 'market-negative') + '">' + safe(x.percent_change_24h) + '%</td><td class="' +
      (Number(x.percent_change_7d) >= 0 ? 'market-positive' : 'market-negative') + '">' + safe(x.percent_change_7d) + '%</td><td>$' + money(x.volume24) + '</td></tr>').join("") +
      '</tbody></table>' : "";
    const directoryHtml = directory.length ? '<div class="list" style="margin-top:10px"><strong class="small">Catálogo completo · consultar activo</strong>' +
      directory.map(x => '<div class="item item-head"><span><strong>' + safe(x.symbol) + ' · ' + safe(x.name) +
      '</strong><small>Activo catalogado · posición ' + safe(x.rank || "s/r") + '</small></span><button class="btn secondary" data-coinid="' +
      safe(x.id) + '">Consultar</button></div>').join("") + '</div>' : "";
    $("cryptoTable").innerHTML = table + directoryHtml || '<div class="empty">No hay coincidencias. Comprueba el nombre o símbolo.</div>';
    $("cryptoStatus").textContent = "Catálogo: " + assets.length.toLocaleString() + " activos · Cotizaciones cargadas: " + tickers.length + ".";
  }
  async function fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }
  async function update(reset) {
    if (busy) return;
    busy = true;
    $("cryptoStatus").textContent = "Consultando datos de mercado…";
    try {
      const start = reset ? 0 : offset;
      const [globalRows, page, directory] = await Promise.all([
        fetchJson(API + "/global/"),
        fetchJson(API + "/tickers/?start=" + start + "&limit=100"),
        assets.length ? Promise.resolve(null) : fetchJson(API + "/assets/")
      ]);
      if (directory) assets = Array.isArray(directory) ? directory : (directory.data || []);
      const global = globalRows[0] || {};
      const rows = page.data || [];
      tickers = reset ? rows : tickers.concat(rows);
      offset = start + rows.length;
      $("cryptoGlobal").innerHTML =
        '<div class="card"><strong>' + money(global.coins_count) + '</strong><small>Criptoactivos catalogados</small></div>' +
        '<div class="card"><strong>$' + money(global.total_mcap) + '</strong><small>Capitalización global USD</small></div>' +
        '<div class="card"><strong>$' + money(global.total_volume) + '</strong><small>Volumen 24 h USD</small></div>' +
        '<div class="card"><strong>' + safe(global.btc_d) + '%</strong><small>Dominancia BTC</small></div>';
      render();
      $("cryptoStatus").textContent += " · Actualizado: " + new Date((page.info?.time || Date.now()/1000) * 1000).toLocaleString();
    } catch (error) {
      $("cryptoStatus").textContent = "Error al consultar el proveedor: " + error.message + ". Se conservan los últimos datos recibidos.";
    } finally {
      busy = false;
    }
  }
  $("refreshCrypto")?.addEventListener("click", () => update(true));
  $("loadMoreCrypto")?.addEventListener("click", () => update(false));
  $("cryptoSearch")?.addEventListener("input", render);
  $("cryptoTable")?.addEventListener("click", async event => {
    const button = event.target.closest("[data-coinid]");
    if (!button) return;
    button.disabled = true;
    button.textContent = "Consultando…";
    try {
      const rows = await fetchJson(API + "/ticker/?id=" + encodeURIComponent(button.dataset.coinid));
      const coin = Array.isArray(rows) ? rows[0] : rows;
      if (!coin) throw new Error("No hay cotización para este activo.");
      tickers = [coin, ...tickers.filter(x => String(x.id) !== String(coin.id))];
      render();
    } catch (error) {
      button.disabled = false;
      button.textContent = "Reintentar";
      $("cryptoStatus").textContent = "No se pudo consultar ese activo: " + error.message;
    }
  });
  document.querySelectorAll(".tab[data-tab='markets']").forEach(button => button.addEventListener("click", () => {
    if (!tickers.length) update(true);
  }));
  setInterval(() => {
    const marketView = $("markets");
    if (!document.hidden && marketView && !marketView.classList.contains("hidden")) update(true);
  }, 5 * 60 * 1000);
})();
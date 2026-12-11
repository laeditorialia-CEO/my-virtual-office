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
  async function loadCandles(symbol, interval) {
    const status = $("candleStatus"), summary = $("candleSummary"), table = $("candleTable");
    status.textContent = "Consultando velas de Binance Spot…";
    summary.innerHTML = "";
    table.innerHTML = '<div class="empty">Cargando histórico…</div>';
    try {
      const pair = String(symbol || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!/^[A-Z0-9]{5,24}$/.test(pair)) throw new Error("Símbolo no válido. Usa un par como BTCUSDT.");
      const url = "https://data-api.binance.vision/api/v3/klines?symbol=" + encodeURIComponent(pair) + "&interval=" + encodeURIComponent(interval) + "&limit=500";
      const response = await fetch(url);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.msg || ("HTTP " + response.status));
      if (!Array.isArray(payload) || payload.length < 20) throw new Error("El proveedor no devolvió suficientes velas para analizar.");
      const candles = payload.map(k => ({ time:k[0], closeTime:k[6], open:+k[1], high:+k[2], low:+k[3], close:+k[4], volume:+k[5] })).filter(c => c.closeTime < Date.now());
      const ema = period => {
        const alpha = 2 / (period + 1);
        let value = candles[0].close;
        for (let i=1;i<candles.length;i++) value = candles[i].close * alpha + value * (1-alpha);
        return value;
      };
      const last = candles[candles.length-1], e20=ema(20), e50=ema(50), e200=candles.length>=200?ema(200):null;
      const bias = last.close>e20 && last.close>e50 && (e200===null || last.close>e200) ? "Sesgo alcista respecto a EMA" :
        last.close<e20 && last.close<e50 && (e200===null || last.close<e200) ? "Sesgo bajista respecto a EMA" : "Estructura mixta / rango";
      const fmt = n => Number(n).toLocaleString("en-US",{maximumFractionDigits:n<1?8:2});
      summary.innerHTML = [
        ["Último cierre","$"+fmt(last.close)],["EMA 20","$"+fmt(e20)],["EMA 50","$"+fmt(e50)],
        ["EMA 200",e200===null?"Histórico insuficiente":"$"+fmt(e200)],["Lectura",bias]
      ].map(([a,b])=>'<div class="card"><strong>'+safe(b)+'</strong><small>'+safe(a)+'</small></div>').join("");
      const recent = candles.slice(-20).reverse();
      table.innerHTML = '<table class="market-table"><thead><tr><th>Fecha</th><th>Apertura</th><th>Máximo</th><th>Mínimo</th><th>Cierre</th><th>Volumen</th></tr></thead><tbody>'+
        recent.map(c=>'<tr><td>'+safe(new Date(c.time).toLocaleString())+'</td><td>'+fmt(c.open)+'</td><td>'+fmt(c.high)+'</td><td>'+fmt(c.low)+'</td><td>'+fmt(c.close)+'</td><td>'+fmt(c.volume)+'</td></tr>').join("")+'</tbody></table>';
      status.textContent = pair+" · "+interval+" · "+candles.length+" velas · fuente Binance Spot · actualizado "+new Date().toLocaleString()+".";
    } catch (error) {
      status.textContent = "No se pudieron cargar las velas: " + error.message;
      summary.innerHTML = "";
      table.innerHTML = '<div class="empty">Sin datos verificables para este par y temporalidad.</div>';
    }
  }
  $("candleForm")?.addEventListener("submit", event => {
    event.preventDefault();
    loadCandles($("candleSymbol").value, $("candleInterval").value);
  });
  async function loadGlobalCatalogue() {
    const status = $("globalMarketStatus"), list = $("globalSymbols");
    try {
      const response = await fetch("https://biquote.io/api/active");
      const data = await response.json();
      if (!response.ok || !Array.isArray(data)) throw new Error("Catálogo no disponible");
      list.innerHTML = data.map(x => '<option value="' + safe(x.name) + '">' + safe(x.description || x.type || "") + '</option>').join("");
      status.textContent = data.length + " instrumentos con actividad reciente · catálogo del proveedor actualizado " + new Date().toLocaleTimeString() + ".";
    } catch (error) {
      status.textContent = "No se pudo cargar el catálogo automático. Puedes introducir un símbolo documentado manualmente.";
    }
  }
  async function loadGlobalCandles(symbol, interval) {
    const status = $("globalMarketStatus"), summary = $("globalMarketSummary"), table = $("globalMarketTable");
    const code = String(symbol || "").trim().toUpperCase();
    if (!/^[A-Z0-9._-]{2,40}$/.test(code)) {
      status.textContent = "Símbolo no válido.";
      return;
    }
    status.textContent = "Consultando cotización y velas en BiQuote…";
    summary.innerHTML = "";
    table.innerHTML = '<div class="empty">Cargando datos…</div>';
    try {
      const base = "https://biquote.io/api/" + encodeURIComponent(code);
      const [quoteResponse, candleResponse] = await Promise.all([
        fetch(base + "?allowStale=false"),
        fetch(base + "/ohlc?interval=" + encodeURIComponent(interval) + "&limit=300")
      ]);
      const quote = await quoteResponse.json();
      const candleData = await candleResponse.json();
      if (!quoteResponse.ok) throw new Error(quote.detail || quote.title || ("Cotización HTTP " + quoteResponse.status));
      if (!candleResponse.ok) throw new Error(candleData.detail || candleData.title || ("Velas HTTP " + candleResponse.status));
      const bars = Array.isArray(candleData.bars) ? candleData.bars.filter(x => !x.isOpen) : [];
      if (bars.length < 20) throw new Error("Histórico insuficiente o sin velas cerradas para este instrumento.");
      const ema = period => {
        const alpha = 2 / (period + 1);
        let value = Number(bars[0].close);
        for (let i=1;i<bars.length;i++) value = Number(bars[i].close) * alpha + value * (1-alpha);
        return value;
      };
      const last = bars[bars.length-1], e20=ema(20), e50=ema(50), e200=bars.length>=200?ema(200):null;
      const price = Number(quote.mid ?? quote.last ?? quote.bid ?? last.close);
      const stale = quote.stale === true || quote.marketState === "closed";
      const bias = Number(last.close)>e20 && Number(last.close)>e50 && (e200===null || Number(last.close)>e200) ? "Sesgo alcista respecto a EMA" :
        Number(last.close)<e20 && Number(last.close)<e50 && (e200===null || Number(last.close)<e200) ? "Sesgo bajista respecto a EMA" : "Estructura mixta / rango";
      const fmt = n => Number(n).toLocaleString("en-US",{maximumFractionDigits:8});
      const cards = [
        ["Precio medio",fmt(price)],["Bid / Ask",fmt(quote.bid)+" / "+fmt(quote.ask)],
        ["Cambio diario",Number.isFinite(Number(quote.dayDiffPercent))?fmt(quote.dayDiffPercent)+"%":"—"],
        ["Estado",stale?"Mercado cerrado / dato antiguo":(quote.marketState || "Cotizando")],
        ["EMA 20 / 50",fmt(e20)+" / "+fmt(e50)],["EMA 200",e200===null?"Histórico insuficiente":fmt(e200)],
        ["Lectura",bias]
      ];
      summary.innerHTML = cards.map(([a,b])=>'<div class="card"><strong>'+safe(b)+'</strong><small>'+safe(a)+'</small></div>').join("");
      const recent = bars.slice(-20).reverse();
      table.innerHTML = '<table class="market-table"><thead><tr><th>Fecha UTC</th><th>Apertura</th><th>Máximo</th><th>Mínimo</th><th>Cierre</th><th>Volumen</th></tr></thead><tbody>'+
        recent.map(c=>'<tr><td>'+safe(new Date(c.openTime).toLocaleString())+'</td><td>'+fmt(c.open)+'</td><td>'+fmt(c.high)+'</td><td>'+fmt(c.low)+'</td><td>'+fmt(c.close)+'</td><td>'+fmt(c.volume ?? c.tickVolume ?? 0)+'</td></tr>').join("")+'</tbody></table>';
      const age = quote.quoteAgeSeconds == null ? "" : " · antigüedad " + quote.quoteAgeSeconds + " s";
      status.textContent = code+" · "+interval+" · "+bars.length+" velas cerradas · fuente BiQuote / "+(quote.source || candleData.source || "MT5") + age + " · "+new Date().toLocaleString()+".";
    } catch (error) {
      status.textContent = "No se pudieron cargar datos: " + error.message;
      summary.innerHTML = "";
      table.innerHTML = '<div class="empty">No hay datos verificables para ese símbolo y temporalidad. Comprueba el catálogo y vuelve a intentarlo.</div>';
    }
  }
  $("globalMarketForm")?.addEventListener("submit", event => {
    event.preventDefault();
    loadGlobalCandles($("globalSymbol").value, $("globalInterval").value);
  });
  loadGlobalCatalogue();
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
(() => {
  const $ = id => document.getElementById(id);
  const safe = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const resolutions={"1m":60,"5m":300,"15m":900,"1h":3600,"4h":14400,"1d":86400,"1w":604800};
  async function phemexBars(symbol, interval, limit=500) {
    const pair=String(symbol||"").trim().toUpperCase();
    if(!/^[A-Z0-9_]{3,30}$/.test(pair)) throw new Error("Contrato Phemex no válido.");
    const response=await fetch("https://api.phemex.com/exchange/public/md/v2/kline/last?symbol="+encodeURIComponent(pair)+"&resolution="+resolutions[interval]+"&limit="+limit);
    const payload=await response.json();
    if(!response.ok || payload.code!==0) throw new Error(payload.msg||"Phemex no ha devuelto datos.");
    const rows=payload.data?.rows||[];
    return rows.map(r=>({time:Number(r[0])*1000,closeTime:(Number(r[0])+Number(r[1]))*1000-1,open:+r[3],high:+r[4],low:+r[5],close:+r[6],volume:+r[7]})).filter(x=>x.closeTime<Date.now()).sort((a,b)=>a.time-b.time);
  }
  async function loadCandles(symbol, interval) {
    const status=$("candleStatus"),summary=$("candleSummary"),table=$("candleTable");
    status.textContent="Consultando contrato de Phemex Futures…";summary.innerHTML="";table.innerHTML='<div class="empty">Cargando histórico Phemex…</div>';
    try {
      const bars=await phemexBars(symbol,interval);
      if(bars.length<20) throw new Error("Histórico insuficiente en Phemex.");
      const ema=n=>{const a=2/(n+1);let v=bars[0].close;for(let i=1;i<bars.length;i++)v=bars[i].close*a+v*(1-a);return v;};
      const last=bars.at(-1),e20=ema(20),e50=ema(50),e200=bars.length>=200?ema(200):null;
      const bias=last.close>e20&&last.close>e50&&(e200===null||last.close>e200)?"Sesgo alcista":last.close<e20&&last.close<e50&&(e200===null||last.close<e200)?"Sesgo bajista":"Estructura mixta / rango";
      const fmt=n=>Number(n).toLocaleString("en-US",{maximumFractionDigits:n<1?8:4});
      summary.innerHTML=[["Último cierre",fmt(last.close)],["EMA 20",fmt(e20)],["EMA 50",fmt(e50)],["EMA 200",e200===null?"Histórico insuficiente":fmt(e200)],["Lectura",bias]].map(([a,b])=>'<div class="card"><strong>'+safe(b)+'</strong><small>'+safe(a)+'</small></div>').join("");
      table.innerHTML='<table class="market-table"><thead><tr><th>Fecha</th><th>Apertura</th><th>Máximo</th><th>Mínimo</th><th>Cierre</th><th>Volumen</th></tr></thead><tbody>'+bars.slice(-20).reverse().map(c=>'<tr><td>'+safe(new Date(c.time).toLocaleString())+'</td><td>'+fmt(c.open)+'</td><td>'+fmt(c.high)+'</td><td>'+fmt(c.low)+'</td><td>'+fmt(c.close)+'</td><td>'+fmt(c.volume)+'</td></tr>').join("")+'</tbody></table>';
      status.textContent=String(symbol).toUpperCase()+" · "+interval+" · "+bars.length+" velas cerradas · Phemex Futures · "+new Date().toLocaleString()+".";
    } catch(e) {status.textContent="No se pudieron cargar datos de Phemex: "+e.message;summary.innerHTML="";table.innerHTML='<div class="empty">Sin datos verificables de Phemex para ese contrato y temporalidad.</div>';}
  }
  const mtf=document.createElement("section");mtf.className="panel";mtf.style.marginTop="12px";
  mtf.innerHTML='<div class="sectionhead"><div><h3>Motor de estructura multitemporal</h3><p class="muted small">4H / 1H contexto · 15M confirmación · 5M / 1M ejecución · Phemex Futures</p></div><button id="runMtf" class="btn">Analizar 5 temporalidades</button></div><div id="mtfStatus" class="small muted">Análisis bajo demanda, solo lectura.</div><div id="mtfResults" class="market-scroll"><div class="empty">Introduce un contrato Phemex y analiza.</div></div><p class="small muted">Estudio de estructura, BOS, barridos de liquidez y OTE 0,60–0,70. No genera órdenes ni garantiza probabilidades.</p>';
  $("candleForm")?.insertAdjacentElement("afterend",mtf);
  const risk=document.createElement("section");risk.className="panel";risk.style.marginTop="12px";
  risk.innerHTML='<div class="sectionhead"><div><h3>Calculadora de riesgo y tamaño</h3><p class="muted small">Cálculo previo para contratos de futuros Phemex.</p></div><span class="tag">Solo cálculo</span></div><div class="form-grid"><label>Capital<input id="riskCapital" type="number" min="0" value="1000"></label><label>Riesgo (%)<input id="riskPercent" type="number" min="0.01" max="100" step="0.01" value="1"></label><label>Entrada<input id="riskEntry" type="number" min="0" step="any"></label><label>Stop loss<input id="riskStop" type="number" min="0" step="any"></label><label>Apalancamiento informativo<input id="riskLeverage" type="number" min="1" value="1"></label><label>Dirección<select id="riskSide"><option value="long">Long</option><option value="short">Short</option></select></label></div><div id="riskOutput" class="grid" style="margin-top:12px"><div class="empty">Introduce entrada y stop.</div></div><p class="small muted">Estimación sin comisiones, financiación, deslizamiento ni reglas de margen específicas del contrato. No ejecuta operaciones.</p>';
  mtf.insertAdjacentElement("afterend",risk);
  const calculate=()=>{const cap=+$("riskCapital").value,pct=+$("riskPercent").value,entry=+$("riskEntry").value,stop=+$("riskStop").value,lev=+$("riskLeverage").value,side=$("riskSide").value,out=$("riskOutput");if(!(cap>0&&pct>0&&pct<=100&&entry>0&&stop>0&&lev>=1)){out.innerHTML='<div class="empty">Completa los valores positivos; riesgo entre 0,01 % y 100 %.</div>';return;}const d=side==="long"?entry-stop:stop-entry;if(d<=0){out.innerHTML='<div class="empty">Stop incorrecto para la dirección elegida.</div>';return;}const cash=cap*pct/100,qty=cash/d,fmt=n=>n.toLocaleString("es-ES",{maximumFractionDigits:8});out.innerHTML=[["Pérdida teórica",fmt(cash)],["Cantidad estimada",fmt(qty)],["Exposición nominal",fmt(qty*entry)],["Margen teórico",fmt(qty*entry/lev)]].map(([a,b])=>'<div class="card"><strong>'+safe(b)+'</strong><small>'+a+'</small></div>').join("");};
  ["riskCapital","riskPercent","riskEntry","riskStop","riskLeverage","riskSide"].forEach(id=>$(id)?.addEventListener("input",calculate));
  $("candleForm")?.addEventListener("submit",e=>{e.preventDefault();loadCandles($("candleSymbol").value,$("candleInterval").value);});
  $("runMtf")?.addEventListener("click",async()=>{const btn=$("runMtf"),status=$("mtfStatus"),results=$("mtfResults"),symbol=$("candleSymbol").value.trim().toUpperCase();btn.disabled=true;status.textContent="Consultando exclusivamente Phemex Futures…";try{const frames=[["4h","Contexto principal"],["1h","Contexto secundario"],["15m","Confirmación"],["5m","Ejecución"],["1m","Afinado"]];const data=await Promise.all(frames.map(async([tf,label])=>{const bars=await phemexBars(symbol,tf,160);if(bars.length<35)throw Error(tf+": histórico insuficiente");const last=bars.at(-1),prev=bars.at(-2),hi=Math.max(...bars.slice(-30,-1).map(x=>x.high)),lo=Math.min(...bars.slice(-30,-1).map(x=>x.low));return{tf,label,last,bos:last.close>hi?"BOS alcista":last.close<lo?"BOS bajista":"Sin BOS",sweep:last.high>hi&&last.close<hi?"Barrido de máximos":last.low<lo&&last.close>lo?"Barrido de mínimos":"Sin barrido"};}));results.innerHTML='<table class="market-table"><thead><tr><th>Marco</th><th>Último cierre</th><th>Estructura</th><th>Liquidez</th></tr></thead><tbody>'+data.map(x=>'<tr><td><strong>'+x.tf+'</strong><br><span class="muted">'+x.label+'</span></td><td>'+x.last.close+'</td><td>'+x.bos+'</td><td>'+x.sweep+'</td></tr>').join("")+'</tbody></table>';status.textContent="Análisis completado con datos de Phemex Futures · "+new Date().toLocaleString();}catch(e){status.textContent="Análisis incompleto: "+e.message;results.innerHTML='<div class="empty">No se pudo completar con datos verificables de Phemex.</div>';}finally{btn.disabled=false;}});
  document.querySelectorAll(".tab[data-tab='markets']").forEach(b=>b.addEventListener("click",()=>{if(!$("candleStatus")?.dataset.loaded){$("candleStatus").dataset.loaded="1";}}));
})();

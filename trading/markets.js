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
  const mtfPanel = document.createElement("section");
  mtfPanel.className = "panel";
  mtfPanel.style.marginTop = "12px";
  mtfPanel.innerHTML = '<div class="sectionhead"><div><h3>Motor de estructura multitemporal</h3><p class="muted small">4H / 1H contexto · 15M confirmación · 5M / 1M ejecución</p></div><button id="runMtf" class="btn">Analizar 5 temporalidades</button></div><div id="mtfStatus" class="small muted">Análisis bajo demanda. Solo lectura técnica; no envía órdenes.</div><div id="mtfResults" class="market-scroll"><div class="empty">Introduce un par en el analizador de velas y pulsa analizar.</div></div><p class="small muted">Busca estructura, ruptura de swing, barrido de liquidez y retroceso OTE 0,60–0,70. Son heurísticas descriptivas, no señales ni probabilidades. La confirmación visual y el control de riesgo siguen siendo necesarios.</p>';
  $("candleForm")?.insertAdjacentElement("afterend", mtfPanel);
  const riskPanel = document.createElement("section");
  riskPanel.className = "panel";
  riskPanel.style.marginTop = "12px";
  riskPanel.innerHTML = '<div class="sectionhead"><div><h3>Calculadora de riesgo y tamaño</h3><p class="muted small">Calcula exposición teórica antes de registrar una operación.</p></div><span class="tag">Solo cálculo</span></div><div class="form-grid"><label>Capital de la cuenta<input id="riskCapital" type="number" min="0" step="any" value="1000"></label><label>Riesgo por operación (%)<input id="riskPercent" type="number" min="0.01" max="100" step="0.01" value="1"></label><label>Precio de entrada<input id="riskEntry" type="number" min="0" step="any" placeholder="Ej. 65000"></label><label>Precio del stop loss<input id="riskStop" type="number" min="0" step="any" placeholder="Ej. 64500"></label><label>Apalancamiento (informativo)<input id="riskLeverage" type="number" min="1" step="1" value="1"></label><label>Dirección<select id="riskSide"><option value="long">Long</option><option value="short">Short</option></select></label></div><div id="riskOutput" class="grid" style="margin-top:12px"><div class="empty">Introduce entrada y stop para calcular el tamaño.</div></div><p class="small muted">Estimación sin comisiones, financiación, deslizamiento ni requisitos de margen del exchange. El apalancamiento no reduce la pérdida económica del movimiento de precio. Comprueba las reglas y el tamaño mínimo del mercado antes de operar.</p>';
  mtfPanel.insertAdjacentElement("afterend", riskPanel);
  const riskInputs=["riskCapital","riskPercent","riskEntry","riskStop","riskLeverage","riskSide"].map($id=> $($id));
  const calculateRisk=()=>{
    const capital=Number($("riskCapital").value),pct=Number($("riskPercent").value),entry=Number($("riskEntry").value),stop=Number($("riskStop").value),lev=Number($("riskLeverage").value),side=$("riskSide").value;
    const out=$("riskOutput");
    if(!(capital>0&&pct>0&&pct<=100&&entry>0&&stop>0&&lev>=1)){
      out.innerHTML='<div class="empty">Completa los valores con números positivos; el riesgo debe estar entre 0,01 % y 100 %.</div>';return;
    }
    const distance=side==="long"?entry-stop:stop-entry;
    if(distance<=0){out.innerHTML='<div class="empty">El stop debe estar por debajo de la entrada en Long y por encima en Short.</div>';return;}
    const riskCash=capital*pct/100,qty=riskCash/distance,notional=qty*entry,margin=notional/lev,stopPct=distance/entry*100;
    const fmt=n=>n.toLocaleString("es-ES",{maximumFractionDigits:8});
    out.innerHTML=[["Pérdida máxima teórica",fmt(riskCash)+" (moneda de la cuenta)"],["Distancia al stop",fmt(distance)+" · "+fmt(stopPct)+"%"],["Cantidad estimada",fmt(qty)],["Exposición nominal",fmt(notional)],["Margen teórico a "+fmt(lev)+"x",fmt(margin)]].map(([a,b])=>'<div class="card"><strong>'+safe(b)+'</strong><small>'+safe(a)+'</small></div>').join("");
  };
  riskInputs.forEach(el=>el?.addEventListener("input",calculateRisk));
  calculateRisk();

  const backtestPanel = document.createElement("section");
  backtestPanel.className = "panel";
  backtestPanel.style.marginTop = "12px";
  backtestPanel.innerHTML = '<div class="sectionhead"><div><h3>Comparador de estrategias · Sweep + MSS + OTE</h3><p class="muted small">Ejecuta tres configuraciones sobre exactamente el mismo histórico para compararlas.</p></div><span class="tag">SIMULACIÓN</span></div><div class="form-grid"><label>Par<input id="btSymbol" value="BTCUSDT" maxlength="24"></label><label>Temporalidad<select id="btInterval"><option value="15m">15 minutos</option><option value="5m">5 minutos</option><option value="1h">1 hora</option><option value="4h">4 horas</option></select></label><label>Capital inicial<input id="btCapital" type="number" min="1" step="any" value="1000"></label><label>Riesgo por operación (%)<input id="btRisk" type="number" min="0.01" max="10" step="0.01" value="1"></label><label>Comisión por lado (%)<input id="btFee" type="number" min="0" max="2" step="0.001" value="0.05"></label></div><button id="runBacktest" class="btn" style="margin-top:8px">Comparar 3 configuraciones</button><div id="btStatus" class="small muted" style="margin-top:8px">Hasta 1.000 velas cerradas: 70 % calibración y 30 % validación fuera de muestra. No se envían órdenes.</div><div id="btSummary" class="market-scroll" style="margin-top:10px"></div><div id="btTrades" class="market-scroll" style="margin-top:10px"></div><p class="small muted">Configuraciones: prudente (30 velas de liquidez, swing 7, objetivo 1,5R), base (20, 5, 2R) y rápida (10, 3, 2R). Todas usan OTE 0,60–0,70. Si stop y objetivo se tocan en la misma vela, se cuenta primero el stop. Las posiciones aún abiertas al final se cierran al último cierre disponible. Datos Binance Spot, no futuros Phemex. Las cifras con menos de 20 operaciones se marcan como muestra baja. Resultados históricos, no predicción; sin deslizamiento ni financiación.</p>';
  riskPanel.insertAdjacentElement("afterend", backtestPanel);
  const backtestConfigs = [
    {name:"Prudente",lookback:30,swing:7,targetR:1.5},
    {name:"Base",lookback:20,swing:5,targetR:2},
    {name:"Rápida",lookback:10,swing:3,targetR:2}
  ];
  const simulateConfig = (bars, config, capital, riskPct, feePct, startTime=null) => {
    const trades=[];let i=startTime===null?config.lookback:Math.max(config.lookback,bars.findIndex(x=>x.time>=startTime)),equity=capital,peak=capital,maxDD=0;
    if(i<config.lookback)i=config.lookback;
    while(i<bars.length-20){
      const b=bars[i],prior=bars.slice(i-config.lookback,i),priorHigh=Math.max(...prior.map(x=>x.high)),priorLow=Math.min(...prior.map(x=>x.low));
      let side=null,stop=null,confirm=-1,impulseHigh=0,impulseLow=0;
      if(b.low<priorLow&&b.close>priorLow){
        const swingHigh=Math.max(...bars.slice(Math.max(0,i-config.swing),i).map(x=>x.high));
        for(let j=i+1;j<Math.min(bars.length-12,i+9);j++)if(bars[j].close>swingHigh){side="long";confirm=j;break;}
        if(side){stop=b.low;impulseLow=b.low;impulseHigh=Math.max(...bars.slice(i,confirm+1).map(x=>x.high));}
      }
      if(!side&&b.high>priorHigh&&b.close<priorHigh){
        const swingLow=Math.min(...bars.slice(Math.max(0,i-config.swing),i).map(x=>x.low));
        for(let j=i+1;j<Math.min(bars.length-12,i+9);j++)if(bars[j].close<swingLow){side="short";confirm=j;break;}
        if(side){stop=b.high;impulseHigh=b.high;impulseLow=Math.min(...bars.slice(i,confirm+1).map(x=>x.low));}
      }
      if(!side||!(impulseHigh>impulseLow)){i++;continue;}
      const range=impulseHigh-impulseLow;
      const zLow=side==="long"?impulseHigh-range*.70:impulseLow+range*.60;
      const zHigh=side==="long"?impulseHigh-range*.60:impulseLow+range*.70;
      const entry=(zLow+zHigh)/2,dist=side==="long"?entry-stop:stop-entry;
      if(!(dist>0)){i=confirm+1;continue;}
      let fill=-1;
      for(let k=confirm+1;k<Math.min(bars.length,confirm+11);k++)if(bars[k].low<=zHigh&&bars[k].high>=zLow){fill=k;break;}
      if(fill<0){i=confirm+1;continue;}
      const target=side==="long"?entry+config.targetR*dist:entry-config.targetR*dist;
      let exit=bars.length-1,exitPrice=bars[exit].close,rawR=((exitPrice-entry)*(side==="long"?1:-1))/dist,outcome="Cierre fin muestra";
      for(let k=fill;k<bars.length;k++){
        const hitStop=side==="long"?bars[k].low<=stop:bars[k].high>=stop;
        const hitTarget=side==="long"?bars[k].high>=target:bars[k].low<=target;
        if(hitStop){exit=k;exitPrice=stop;rawR=-1;outcome="Stop";break;}
        if(hitTarget){exit=k;exitPrice=target;rawR=config.targetR;outcome="Objetivo "+config.targetR+"R";break;}
      }
      const feeR=(feePct/100)*(entry+exitPrice)/dist;
      const netR=rawR-feeR,riskCash=equity*riskPct/100,pnl=riskCash*netR;
      equity+=pnl;peak=Math.max(peak,equity);maxDD=Math.max(maxDD,peak>0?(peak-equity)/peak*100:0);
      trades.push({side,entry,stop,target,fillTime:bars[fill].time,exitTime:bars[exit].time,outcome,netR,pnl,equity});
      i=exit+1;
    }
    const wins=trades.filter(t=>t.netR>0),losses=trades.filter(t=>t.netR<=0),grossWin=wins.reduce((a,t)=>a+t.netR,0),grossLoss=Math.abs(losses.reduce((a,t)=>a+t.netR,0));
    const expectancy=trades.length?trades.reduce((a,t)=>a+t.netR,0)/trades.length:0;
    const pf=grossLoss?grossWin/grossLoss:(grossWin?Infinity:0);
    return {config,trades,equity,returnPct:(equity/capital-1)*100,maxDD,winRate:trades.length?wins.length/trades.length*100:0,expectancy,pf};
  };
  const runBacktest = async () => {
    const button=$("runBacktest"),status=$("btStatus"),summary=$("btSummary"),table=$("btTrades");
    const symbol=String($("btSymbol").value||"").trim().toUpperCase().replace(/[^A-Z0-9]/g,"");
    const interval=$("btInterval").value,capital=Number($("btCapital").value),riskPct=Number($("btRisk").value),feePct=Number($("btFee").value);
    if(!/^[A-Z0-9]{5,24}$/.test(symbol)||!(capital>0&&riskPct>0&&riskPct<=10&&feePct>=0&&feePct<=2)){status.textContent="Revisa el par, capital, riesgo (0,01–10 %) y comisión (0–2 %).";return;}
    button.disabled=true;button.textContent="Comparando…";summary.innerHTML="";table.innerHTML="";
    status.textContent="Descargando histórico común para las tres configuraciones…";
    try{
      const url="https://data-api.binance.vision/api/v3/klines?symbol="+encodeURIComponent(symbol)+"&interval="+encodeURIComponent(interval)+"&limit=1000";
      const response=await fetch(url),payload=await response.json();
      if(!response.ok||!Array.isArray(payload))throw new Error(payload.msg||"Histórico no disponible");
      const bars=payload.map(k=>({time:k[0],closeTime:k[6],open:+k[1],high:+k[2],low:+k[3],close:+k[4]})).filter(x=>x.closeTime<Date.now());
      if(bars.length<150)throw new Error("Se necesitan al menos 150 velas cerradas para separar calibración y validación.");
      const split=Math.floor(bars.length*.70),splitTime=bars[split].time;
      const results=backtestConfigs.map(c=>({config:c,train:simulateConfig(bars.slice(0,split),c,capital,riskPct,feePct),test:simulateConfig(bars,c,capital,riskPct,feePct,splitTime)}));
      const fmt=n=>Number(n).toLocaleString("es-ES",{maximumFractionDigits:2});
      summary.innerHTML='<div class="small muted">Calibración: primeras 70 % de velas · Validación fuera de muestra: últimas 30 % (desde '+safe(new Date(splitTime).toLocaleString())+'). Los parámetros no se reajustan durante la validación.</div><table class="market-table"><thead><tr><th>Configuración</th><th>Periodo</th><th>Trades</th><th>Acierto</th><th>Expectativa R</th><th>PF</th><th>Rentabilidad</th><th>DD</th></tr></thead><tbody>'+results.flatMap(r=>[["Calibración",r.train],["Fuera de muestra",r.test]].map(([label,v])=>'<tr><td><strong>'+safe(r.config.name)+'</strong><br><span class="muted">'+r.config.lookback+' / '+r.config.swing+' / '+r.config.targetR+'R</span></td><td>'+label+'</td><td>'+v.trades.length+(v.trades.length<20?' · muestra baja':'')+'</td><td>'+fmt(v.winRate)+'%</td><td>'+fmt(v.expectancy)+'</td><td>'+(Number.isFinite(v.pf)?fmt(v.pf):"∞")+'</td><td>'+fmt(v.returnPct)+'%</td><td>'+fmt(v.maxDD)+'%</td></tr>')).join("")+'</tbody></table>';
      const eligible=results.filter(r=>r.train.trades.length>=20).sort((a,b)=>b.train.expectancy-a.train.expectancy);
      const best=eligible[0]||null;
      const selectionNote=best?'Seleccionada en calibración (70 %): '+safe(best.config.name)+'. Evaluación independiente en el 30 % reservado: '+best.test.trades.length+' operaciones · expectativa '+fmt(best.test.expectancy)+'R · rentabilidad '+fmt(best.test.returnPct)+'% · drawdown '+fmt(best.test.maxDD)+'%.':'Sin selección: ninguna configuración alcanza 20 operaciones en calibración. Amplía el histórico antes de extraer conclusiones.';
      table.innerHTML='<div class="item"><strong>'+selectionNote+'</strong><p>La selección usa exclusivamente el periodo de calibración. El periodo fuera de muestra no interviene en la elección. Una muestra corta no permite concluir que una configuración sea superior; la validación no garantiza resultados futuros.</p></div>'+results.map(r=>'<details class="item"><summary><strong>'+safe(r.config.name)+'</strong> · calibración '+r.train.trades.length+' / validación '+r.test.trades.length+' operaciones</summary><table class="market-table"><thead><tr><th>Periodo</th><th>Entrada</th><th>Lado</th><th>Precio</th><th>Salida</th><th>Resultado</th><th>Neto R</th></tr></thead><tbody>'+[...r.train.trades.map(t=>({...t,period:"Calibración"})),...r.test.trades.map(t=>({...t,period:"Fuera de muestra"}))].reverse().map(t=>'<tr><td>'+t.period+'</td><td>'+safe(new Date(t.fillTime).toLocaleString())+'</td><td>'+t.side.toUpperCase()+'</td><td>'+safe(t.entry)+'</td><td>'+safe(new Date(t.exitTime).toLocaleString())+'</td><td>'+safe(t.outcome)+'</td><td>'+fmt(t.netR)+'</td></tr>').join("")+'</tbody></table></details>').join("");
      status.textContent="Comparación terminada · "+bars.length+" velas cerradas · "+symbol+" "+interval+" · "+new Date(bars[0].time).toLocaleString()+" a "+new Date(bars.at(-1).time).toLocaleString()+".";
    }catch(error){status.textContent="Comparación incompleta: "+error.message;summary.innerHTML="";table.innerHTML='<div class="empty">No hay resultados verificables para esta consulta.</div>';}
    finally{button.disabled=false;button.textContent="Comparar 3 configuraciones";}
  };
  $("runBacktest").addEventListener("click",runBacktest);

  const pivotAt = (bars, index, field, span=2) => {
    const value = Number(bars[index]?.[field]);
    if (!Number.isFinite(value)) return false;
    for (let j=index-span;j<=index+span;j++) {
      if (j===index || j<0 || j>=bars.length) continue;
      const other = Number(bars[j]?.[field]);
      if (field==="high" ? other>=value : other<=value) return false;
    }
    return true;
  };
  const analyzeFrame = async (symbol, interval) => {
    const url = "https://data-api.binance.vision/api/v3/klines?symbol="+encodeURIComponent(symbol)+"&interval="+interval+"&limit=160";
    const response = await fetch(url);
    const data = await response.json();
    if (!response.ok || !Array.isArray(data)) throw new Error(data.msg || "Feed no disponible");
    const bars = data.map(k=>({time:k[0],closeTime:k[6],open:+k[1],high:+k[2],low:+k[3],close:+k[4]})).filter(x=>x.closeTime<Date.now());
    if (bars.length<35) throw new Error("Histórico insuficiente");
    const swingsHigh=[], swingsLow=[];
    for(let i=2;i<bars.length-2;i++){
      if(pivotAt(bars,i,"high"))swingsHigh.push({index:i,price:bars[i].high});
      if(pivotAt(bars,i,"low"))swingsLow.push({index:i,price:bars[i].low});
    }
    const last=bars[bars.length-1], prev=bars[bars.length-2];
    const sh=swingsHigh.at(-1), sl=swingsLow.at(-1);
    const priorHigh=swingsHigh.length>1?swingsHigh.at(-2):null;
    const priorLow=swingsLow.length>1?swingsLow.at(-2):null;
    const ema=(period)=>{const a=2/(period+1);let v=bars[0].close;for(let i=1;i<bars.length;i++)v=bars[i].close*a+v*(1-a);return v;};
    const e20=ema(20),e50=ema(50);
    const trend=last.close>e20&&e20>e50?"Alcista":last.close<e20&&e20<e50?"Bajista":"Mixta";
    const bosUp=!!sh&&last.close>sh.price, bosDown=!!sl&&last.close<sl.price;
    const sweepHigh=!!priorHigh&&last.high>priorHigh.price&&last.close<priorHigh.price;
    const sweepLow=!!priorLow&&last.low<priorLow.price&&last.close>priorLow.price;
    let ote="No calculable";
    if(sh&&sl){
      const bullish=sh.index>sl.index;
      const low=bullish?sl.price:sh.price, high=bullish?sh.price:sl.price, range=high-low;
      if(range>0){
        const z1=bullish?high-range*.70:low+range*.60;
        const z2=bullish?high-range*.60:low+range*.70;
        ote=Math.min(z1,z2).toPrecision(7)+" – "+Math.max(z1,z2).toPrecision(7);
      }
    }
    return {interval,last,trend,bos:bosUp?"BOS alcista":bosDown?"BOS bajista":"Sin BOS confirmado",sweep:sweepHigh?"Barrido de máximos":sweepLow?"Barrido de mínimos":"Sin barrido confirmado",ote,e20,e50};
  };
  const runMtf = async () => {
    const button=$("runMtf"),status=$("mtfStatus"),results=$("mtfResults");
    const symbol=String($("candleSymbol")?.value||"BTCUSDT").trim().toUpperCase().replace(/[^A-Z0-9]/g,"");
    if(!/^[A-Z0-9]{5,24}$/.test(symbol)){status.textContent="Introduce un par válido, por ejemplo BTCUSDT.";return;}
    button.disabled=true;button.textContent="Analizando…";status.textContent="Consultando datos cerrados de Binance Spot para "+symbol+"…";
    results.innerHTML='<div class="empty">Analizando estructura y liquidez…</div>';
    const frames=[["4h","Contexto principal"],["1h","Contexto secundario"],["15m","Confirmación"],["5m","Ejecución"],["1m","Afinado"]];
    try{
      const data=await Promise.all(frames.map(async ([tf,label])=>({tf,label,...await analyzeFrame(symbol,tf)})));
      results.innerHTML='<table class="market-table"><thead><tr><th>Marco</th><th>Tendencia EMA</th><th>Estructura</th><th>Liquidez</th><th>OTE 0,60–0,70</th></tr></thead><tbody>'+
        data.map(x=>'<tr><td><strong>'+x.tf+'</strong><br><span class="muted">'+x.label+'</span></td><td>'+x.trend+'</td><td>'+x.bos+'</td><td>'+x.sweep+'</td><td>'+x.ote+'</td></tr>').join("")+'</tbody></table>'+
        '<div class="item" style="margin-top:9px"><strong>Lectura del conjunto</strong><p>4H/1H definen el contexto; 15M debe aportar confirmación estructural; 5M/1M sirven para estudiar la ejecución. Si los marcos discrepan o no hay ruptura/barrido verificable, el resultado es inconcluso. No se genera una orden ni una recomendación automática.</p><p>Última vela cerrada 1M: '+new Date(data.at(-1).last.time).toLocaleString()+' · '+symbol+'</p></div>';
      status.textContent="Análisis completado · 5 marcos · "+symbol+" · "+new Date().toLocaleString()+".";
    }catch(error){status.textContent="Análisis incompleto: "+error.message;results.innerHTML='<div class="empty">No se puede completar la lectura con datos verificables. Comprueba el par y vuelve a intentarlo.</div>';}
    finally{button.disabled=false;button.textContent="Analizar 5 temporalidades";}
  };
  $("runMtf")?.addEventListener("click",runMtf);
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
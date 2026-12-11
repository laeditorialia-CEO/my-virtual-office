(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const timeframes = ["4h","1h","15m","5m","1m"];
  const labels = {"4h":"4 horas · contexto macro","1h":"1 hora · estructura","15m":"15 minutos · confirmación","5m":"5 minutos · preparación","1m":"1 minuto · ejecución"};
  const skills = [
    ["Estructura de mercado","HH/HL, LH/LL, swings, BOS, CHoCH y MSS"],
    ["Liquidez institucional","Equal highs/lows, pools, barridos, inducement y reclaim"],
    ["SMC / Order Flow","Order blocks, breaker blocks, mitigation y displacement"],
    ["Ineficiencias","Fair Value Gaps, gaps, desequilibrios y zonas de reequilibrio"],
    ["Fibonacci y OTE","Impulsos, retrocesos 0,60–0,70, invalidación y objetivos"],
    ["Tendencia y medias","EMA 20/50/200, alineación, pendiente y régimen"],
    ["Momentum","RSI, divergencias, MACD y aceleración/desaceleración"],
    ["Volumen","Volumen relativo, expansión, clímax y VWAP aproximado"],
    ["Volatilidad","ATR, rango, compresión/expansión y bandas de Bollinger"],
    ["Acción del precio","Rechazos, engulfing, pin bars, inside bars y cierres"],
    ["Multi-timeframe","Contexto 4H/1H, confirmación 15M y timing 5M/1M"],
    ["Riesgo y validación","R:R, invalidación, costes, muestra histórica y no-trade"]
  ];
  const panel = document.createElement("section");
  panel.className = "panel";
  panel.style.marginTop = "12px";
  panel.id = "strategyBrain";
  panel.innerHTML = '<div class="sectionhead"><div><h3>Cerebro estratega · Análisis técnico</h3><p class="muted small">Motor cuantitativo local · 5 temporalidades · solo lectura y simulación</p></div><span class="tag">BETA · SIN ÓRDENES</span></div>' +
    '<div class="form-grid"><label>Activo Binance Spot<input id="brainSymbol" value="BTCUSDT" maxlength="24" autocapitalize="characters" placeholder="BTCUSDT"></label><label>Contexto de mercado<select id="brainMode"><option value="balanced">Equilibrado</option><option value="strict">Muy selectivo</option><option value="momentum">Continuación de tendencia</option></select></label></div>' +
    '<button id="brainRun" class="btn" style="margin-top:10px">Ejecutar análisis completo</button><div id="brainStatus" class="small muted" style="margin-top:9px">Preparado. Descarga velas cerradas de 4H, 1H, 15M, 5M y 1M al ejecutar.</div>' +
    '<div id="brainVerdict" style="margin-top:12px"></div><div id="brainFrames" class="grid" style="margin-top:10px"></div><div id="brainEvidence" style="margin-top:10px"></div>' +
    '<details style="margin-top:12px"><summary><strong>Biblioteca de especialidades del estratega (12)</strong></summary><div class="grid" style="margin-top:10px">' +
    skills.map(([a,b])=>'<div class="card"><strong>'+esc(a)+'</strong><small>'+esc(b)+'</small></div>').join("") +
    '</div></details><p class="small muted" style="margin-top:10px">Las puntuaciones son confluencias heurísticas, no probabilidades ni recomendaciones. Binance Spot no equivale a futuros Phemex. No se envían órdenes, no se conecta a cuentas de exchange y no se ejecutan operaciones.</p>';
  const anchor = document.querySelector("#runMtf")?.closest(".panel") || document.querySelector("#candleForm");
  if (anchor) { anchor.insertAdjacentElement("afterend", panel); if (anchor.querySelector("#runMtf")) anchor.hidden = true; }
  else document.querySelector("#markets")?.prepend(panel);

  const fmt = n => Number.isFinite(n) ? n.toLocaleString("es-ES",{maximumFractionDigits:n<1?6:2}) : "—";
  const mean = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : 0;
  function ema(values, period) {
    if (values.length < period) return null;
    const k=2/(period+1); let v=mean(values.slice(0,period));
    for(let i=period;i<values.length;i++) v=values[i]*k+v*(1-k);
    return v;
  }
  function rsi(values, period=14) {
    if(values.length<=period) return null;
    let gains=0,losses=0;
    for(let i=values.length-period;i<values.length;i++){const d=values[i]-values[i-1];if(d>0)gains+=d;else losses-=d;}
    if(losses===0)return 100;
    return 100-100/(1+gains/losses);
  }
  function atr(bars, period=14) {
    if(bars.length<period+1)return null;
    const tr=bars.slice(-period).map((b,i)=>{const prev=bars[bars.length-period+i-1];return Math.max(b.high-b.low,Math.abs(b.high-prev.close),Math.abs(b.low-prev.close));});
    return mean(tr);
  }
  function pivots(bars, left=3, right=3) {
    const highs=[],lows=[];
    for(let i=left;i<bars.length-right;i++){
      const b=bars[i];
      if(bars.slice(i-left,i+right+1).every((x,j)=>j===left||b.high>=x.high))highs.push({i,price:b.high});
      if(bars.slice(i-left,i+right+1).every((x,j)=>j===left||b.low<=x.low))lows.push({i,price:b.low});
    }
    return {highs,lows};
  }
  function analyze(bars, tf) {
    const closes=bars.map(x=>x.close), last=bars[bars.length-1], prev=bars[bars.length-2];
    const e20=ema(closes,20),e50=ema(closes,50),e200=ema(closes,200),mom=rsi(closes),vol=atr(bars);
    const p=pivots(bars.slice(-100),3,3), highs=p.highs, lows=p.lows;
    const h1=highs.at(-1),h2=highs.at(-2),l1=lows.at(-1),l2=lows.at(-2);
    const bullishStructure=!!(h1&&h2&&l1&&l2&&h1.price>h2.price&&l1.price>l2.price);
    const bearishStructure=!!(h1&&h2&&l1&&l2&&h1.price<h2.price&&l1.price<l2.price);
    const recent=bars.slice(-21,-1), poolHigh=Math.max(...recent.map(x=>x.high)),poolLow=Math.min(...recent.map(x=>x.low));
    const sweepLow=last.low<poolLow&&last.close>poolLow, sweepHigh=last.high>poolHigh&&last.close<poolHigh;
    const swingHigh=Math.max(...bars.slice(-12,-2).map(x=>x.high)),swingLow=Math.min(...bars.slice(-12,-2).map(x=>x.low));
    const bullMss=last.close>swingHigh&&prev.close<=swingHigh, bearMss=last.close<swingLow&&prev.close>=swingLow;
    const bullTrend=e20!==null&&e50!==null&&last.close>e20&&e20>e50&&(e200===null||last.close>e200);
    const bearTrend=e20!==null&&e50!==null&&last.close<e20&&e20<e50&&(e200===null||last.close<e200);
    const volAvg=mean(bars.slice(-21,-1).map(x=>x.volume)),relVol=volAvg?last.volume/volAvg:null;
    const vwapBars=bars.slice(-50),vwapDen=vwapBars.reduce((s,b)=>s+b.volume,0),vwap=vwapDen?vwapBars.reduce((s,b)=>s+((b.high+b.low+b.close)/3)*b.volume,0)/vwapDen:null;
    const macdFast=ema(closes,12),macdSlow=ema(closes,26),macdLine=macdFast!==null&&macdSlow!==null?macdFast-macdSlow:null;
    const macdHist=macdLine!==null?macdLine-(ema(closes.slice(-35),9)??macdLine):null;
    const rangeHigh=Math.max(...bars.slice(-40).map(x=>x.high)),rangeLow=Math.min(...bars.slice(-40).map(x=>x.low));
    const span=rangeHigh-rangeLow;
    const oteBull=span>0?{low:rangeHigh-span*.70,high:rangeHigh-span*.60}:null;
    const oteBear=span>0?{low:rangeLow+span*.60,high:rangeLow+span*.70}:null;
    const inBullOte=!!(oteBull&&last.close>=oteBull.low&&last.close<=oteBull.high);
    const inBearOte=!!(oteBear&&last.close>=oteBear.low&&last.close<=oteBear.high);
    const candleRange=last.high-last.low,body=Math.abs(last.close-last.open);
    const bullishEngulf=last.close>last.open&&prev.close<prev.open&&last.close>=prev.open&&last.open<=prev.close;
    const bearishEngulf=last.close<last.open&&prev.close>prev.open&&last.close<=prev.open&&last.open>=prev.close;
    const bullFvg=bars.length>=3&&bars.at(-1).low>bars.at(-3).high?{low:bars.at(-3).high,high:bars.at(-1).low}:null;
    const bearFvg=bars.length>=3&&bars.at(-1).high<bars.at(-3).low?{low:bars.at(-1).high,high:bars.at(-3).low}:null;
    const bullOb=[...bars.slice(-15,-1)].reverse().find(x=>x.close<x.open&&last.close>x.high);
    const bearOb=[...bars.slice(-15,-1)].reverse().find(x=>x.close>x.open&&last.close<x.low);
    const bullPoints=[bullTrend?1:0,bullishStructure?1:0,sweepLow?2:0,bullMss?2:0,inBullOte?1:0,bullishEngulf?1:0,relVol!==null&&relVol>1.5&&last.close>last.open?1:0,vwap!==null&&last.close>vwap?1:0].reduce((a,b)=>a+b,0);
    const bearPoints=[bearTrend?1:0,bearishStructure?1:0,sweepHigh?2:0,bearMss?2:0,inBearOte?1:0,bearishEngulf?1:0,relVol!==null&&relVol>1.5&&last.close<last.open?1:0,vwap!==null&&last.close<vwap?1:0].reduce((a,b)=>a+b,0);
    return {tf,last,e20,e50,e200,mom,vol,relVol,vwap,macdHist,bullishStructure,bearishStructure,sweepLow,sweepHigh,bullMss,bearMss,bullTrend,bearTrend,inBullOte,inBearOte,oteBull,oteBear,bullishEngulf,bearishEngulf,bullFvg,bearFvg,bullOb,bearOb,bullPoints,bearPoints,rangeHigh,rangeLow};
  }
  async function load(tf,symbol){
    const u="https://data-api.binance.vision/api/v3/klines?symbol="+encodeURIComponent(symbol)+"&interval="+tf+"&limit=300";
    const r=await fetch(u,{cache:"no-store"});const data=await r.json();
    if(!r.ok)throw new Error(data.msg||("HTTP "+r.status));
    if(!Array.isArray(data)||data.length<210)throw new Error(tf+": histórico insuficiente (se necesitan al menos 210 velas).");
    return data.filter(k=>Number(k[6])<Date.now()).map(k=>({time:+k[0],open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[5]}));
  }
  function render(results,symbol,mode){
    const order=results.map(x=>x.result),higher=order.slice(0,2),confirm=order[2],execution=order.slice(3);
    const bullHigher=higher.reduce((s,x)=>s+x.bullPoints,0),bearHigher=higher.reduce((s,x)=>s+x.bearPoints,0);
    const bullExec=execution.reduce((s,x)=>s+x.bullPoints,0),bearExec=execution.reduce((s,x)=>s+x.bearPoints,0);
    let direction="NEUTRAL",score=0,reason="No hay alineación suficiente entre contexto, confirmación y ejecución.";
    if(bullHigher>=2&&confirm.bullPoints>=3&&bullExec>=2&&bullHigher+confirm.bullPoints+bullExec>bearHigher+confirm.bearPoints+bearExec){direction="ALCISTA";score=bullHigher+confirm.bullPoints+bullExec;reason="El contexto superior favorece largos y hay confluencia en confirmación/ejecución.";}
    if(bearHigher>=2&&confirm.bearPoints>=3&&bearExec>=2&&bearHigher+confirm.bearPoints+bearExec>bullHigher+confirm.bullPoints+bullExec){direction="BAJISTA";score=bearHigher+confirm.bearPoints+bearExec;reason="El contexto superior favorece cortos y hay confluencia en confirmación/ejecución.";}
    if(mode==="strict"&&score<13){direction="NEUTRAL";reason="Filtro estricto: confluencia insuficiente; esperar.";}
    if(mode==="momentum"&&direction!=="NEUTRAL"&&!higher.every(x=>direction==="ALCISTA"?x.bullTrend:x.bearTrend)){direction="NEUTRAL";reason="El modo tendencia exige alineación EMA en 4H y 1H.";}
    const aligned=direction!=="NEUTRAL", strongest=direction==="ALCISTA"?"bull":direction==="BAJISTA"?"bear":null;
    const fmtPrice=x=>fmt(x);
    $("brainVerdict").innerHTML='<div class="card"><div class="sectionhead"><strong>Dictamen del estratega · '+esc(symbol)+'</strong><span class="tag">'+direction+'</span></div><div style="font-size:20px;font-weight:800;margin:8px 0">'+(aligned?"Contexto "+direction.toLowerCase()+" · "+score+" puntos de confluencia":"SIN OPERACIÓN · esperar")+'</div><p>'+esc(reason)+'</p><p class="small muted">Puntos de confluencia internos; no son porcentaje de acierto ni probabilidad.</p></div>';
    $("brainFrames").innerHTML=results.map(({tf,result:x})=>{
      const side=x.bullPoints>x.bearPoints?"Alcista":x.bearPoints>x.bullPoints?"Bajista":"Mixta";
      return '<div class="card"><strong>'+esc(labels[tf])+'</strong><div style="font-size:17px;font-weight:800;margin:5px 0">'+side+'</div><small>Cierre: '+fmtPrice(x.last.close)+' · RSI: '+fmt(x.mom)+' · ATR: '+fmt(x.vol)+'</small><small>EMA20/50: '+fmt(x.e20)+' / '+fmt(x.e50)+'</small><small>Confluencia L/S: '+x.bullPoints+' / '+x.bearPoints+'</small><small>Volumen relativo: '+(x.relVol===null?"—":fmt(x.relVol)+"x")+'</small></div>';
    }).join("");
    const c=confirm,ex=execution.at(-1),x=strongest?ex[strongest+"Points"]:null;
    const evidence=[];
    for(const {tf,result:a} of results){
      const f=direction==="ALCISTA"?"bull":"bear";
      if(a[f+"Trend"])evidence.push(tf+": medias alineadas con el sesgo "+direction.toLowerCase()+".");
      if(a[f==="bull"?"sweepLow":"sweepHigh"])evidence.push(tf+": barrido y recuperación de liquidez detectados.");
      if(a[f==="bull"?"bullMss":"bearMss"])evidence.push(tf+": ruptura de estructura compatible con MSS.");
      if(a[f==="bull"?"inBullOte":"inBearOte"])evidence.push(tf+": cierre dentro de la zona OTE aproximada 0,60–0,70.");
      if(a[f==="bull"?"bullFvg":"bearFvg"])evidence.push(tf+": desequilibrio/FVG reciente.");
      if(a[f==="bull"?"bullOb":"bearOb"])evidence.push(tf+": posible order block (heurística, requiere revisión).");
      if(a.relVol!==null&&a.relVol>1.5)evidence.push(tf+": volumen superior a 1,5 veces la media reciente.");
    }
    if(!evidence.length)evidence.push("No se han confirmado confluencias de calidad. Evitar anticiparse.");
    const invalidation=direction==="ALCISTA"?Math.min(...higher.map(a=>a.rangeLow)):direction==="BAJISTA"?Math.max(...higher.map(a=>a.rangeHigh)):null;
    $("brainEvidence").innerHTML='<div class="card"><strong>Pruebas y condiciones</strong><ul>'+evidence.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ul>'+(aligned?'<p><strong>Invalidación estructural orientativa:</strong> '+fmt(invalidation)+'</p>':'')+'<p><strong>Confirmación pendiente:</strong> esperar cierre válido y pullback; no perseguir velas. Revisar spread, liquidez, noticias y riesgo antes de plantear una operación.</p><p><strong>OTE superior:</strong> '+(direction==="ALCISTA"&&higher[0].oteBull?fmt(higher[0].oteBull.low)+" – "+fmt(higher[0].oteBull.high):direction==="BAJISTA"&&higher[0].oteBear?fmt(higher[0].oteBear.low)+" – "+fmt(higher[0].oteBear.high):"No aplicable / sin sesgo")+'</p></div>';
  }
  $("brainRun").addEventListener("click",async()=>{
    const symbol=$("brainSymbol").value.trim().toUpperCase().replace(/[^A-Z0-9]/g,""),mode=$("brainMode").value,button=$("brainRun");
    if(!/^[A-Z0-9]{5,24}$/.test(symbol)){ $("brainStatus").textContent="Introduce un símbolo válido, por ejemplo BTCUSDT.";return; }
    button.disabled=true;button.textContent="Analizando 5 temporalidades…";$("brainStatus").textContent="Descargando datos públicos de Binance Spot. No se envían órdenes.";
    $("brainVerdict").innerHTML="";$("brainFrames").innerHTML="";$("brainEvidence").innerHTML="";
    try{
      const data=await Promise.all(timeframes.map(async tf=>({tf,result:analyze(await load(tf,symbol),tf)})));
      render(data,symbol,mode);$("brainStatus").textContent=symbol+" · 4H/1H/15M/5M/1M · 300 velas por marco · actualizado "+new Date().toLocaleString("es-ES")+".";
    }catch(e){$("brainStatus").textContent="Análisis incompleto: "+(e.message||"error de datos")+". No se emite dictamen con datos parciales.";}
    finally{button.disabled=false;button.textContent="Ejecutar análisis completo";}
  });
})();
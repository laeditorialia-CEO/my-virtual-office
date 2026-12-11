(() => {
"use strict";
const $=id=>document.getElementById(id);
const panel=document.createElement("section");panel.className="panel";panel.id="strategyBrain";panel.style.marginTop="12px";
panel.innerHTML='<div class="sectionhead"><div><h3>Escáner estratega · OB + OTE</h3><p class="muted small">Búsqueda automática · cada temporalidad independiente · largos y cortos</p></div><span class="tag">SOLO ANÁLISIS</span></div><div class="market-metric" id="scanStats"><div class="card"><strong>—</strong><small>Activos revisados</small></div><div class="card"><strong>—</strong><small>Marcos revisados</small></div><div class="card"><strong>—</strong><small>Oportunidades activadas</small></div></div><div id="scanStatus" class="notice">Cargando el último escaneo automático…</div><div class="small muted">Se muestran largos y cortos de la temporalidad seleccionada. Pulsa una idea para abrir su ficha y gráfico.</div><div id="scanList" class="list"><div class="empty">Esperando datos del escáner.</div></div><p class="small muted">Los dos patrones tienen idéntica prioridad: OB + OTE directo y ruptura de OB menor + retesteo OB/OTE. Se ordenan por hora de activación, más recientes primero. No se envían órdenes.</p><details><summary><strong>Reglas aplicadas</strong></summary><ul class="small muted"><li>OB y OTE se buscan arriba y abajo del precio.</li><li>Patrón 1: confluencia OB/OTE y vela de rechazo.</li><li>Patrón 2: ruptura de OB menor, retesteo del movimiento y rechazo en zona OTE.</li><li>Los siete marcos (1m, 5m, 15m, 1h, 4h, 1d y 1w) se analizan de forma autónoma cuando el proveedor ofrece datos.</li><li>Los resultados son heurísticos y requieren verificación antes de cualquier decisión.</li></ul></details>';
document.querySelector("#marketResultsPanel")?.prepend(panel);
const tfGroups=document.createElement("div");tfGroups.id="timeframeIdeaGroups";tfGroups.className="timeframe-idea-groups";$("timeframeChoices")?.insertAdjacentElement("afterend",tfGroups);

const style=document.createElement("style");style.textContent=`
.idea-card{cursor:pointer;transition:border-color .15s,transform .15s}.idea-card:hover{border-color:var(--cyan);transform:translateY(-1px)}
.timeframe-idea-groups{display:grid;gap:12px;margin-top:14px}.timeframe-idea-group{border:1px solid var(--line);border-radius:12px;background:#0d1d35;padding:12px}.timeframe-idea-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}.timeframe-idea-head strong{font-size:14px}.timeframe-idea-list{display:grid;gap:7px}.timeframe-idea{width:100%;text-align:left;color:var(--ink);background:#142946;border:1px solid var(--line);border-radius:9px;padding:10px;cursor:pointer}.timeframe-idea:hover{border-color:var(--cyan);background:#193653}.timeframe-idea strong{display:block}.timeframe-idea small{display:block;color:var(--muted);margin-top:3px}.timeframe-idea-empty{padding:10px;border:1px dashed #3a587c;border-radius:9px;color:var(--muted);font-size:12px}
.idea-detail{margin-top:12px}.idea-chart-wrap{position:relative;overflow:hidden;border:1px solid var(--line);border-radius:12px;background:#081326;min-height:360px}.idea-chart-wrap iframe{display:block;width:100%;height:420px;border:0}.idea-chart-hit{position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent;cursor:zoom-in}.idea-detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.idea-detail-grid .card{min-width:0}.chart-modal{position:fixed;inset:0;z-index:99999;background:#020812ed;padding:12px;display:none;align-items:center;justify-content:center}.chart-modal.open{display:flex}.chart-modal-inner{width:min(1400px,100%);height:min(92vh,950px);background:#081326;border:1px solid #45698f;border-radius:14px;overflow:hidden;display:flex;flex-direction:column}.chart-modal-head{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;gap:8px}.chart-modal iframe{width:100%;height:100%;border:0;flex:1}@media(max-width:600px){.idea-chart-wrap{min-height:300px}.idea-chart-wrap iframe{height:340px}.idea-detail-grid{grid-template-columns:1fr}.chart-modal{padding:5px}.chart-modal-inner{height:96vh}}`;
document.head.appendChild(style);
const detail=document.createElement("section");detail.id="scanIdeaDetail";detail.className="panel idea-detail hidden";detail.innerHTML='<div class="sectionhead"><div><div class="eyebrow">FICHA DE IDEA · TRADING INTELLIGENCE</div><h3 id="ideaTitle">Idea de trading</h3><p id="ideaMeta" class="small muted"></p></div><button type="button" class="btn ghost" id="ideaBack">← Volver a ideas</button></div><div id="ideaChartWrap" class="idea-chart-wrap"><div class="empty">Cargando gráfico de TradingView…</div></div><p class="small muted">Toca el gráfico para ampliarlo. Gráfico externo de TradingView; comprueba que el símbolo y la fuente coinciden con la idea.</p><div id="ideaNumbers" class="idea-detail-grid"></div><div class="item" style="margin-top:10px"><strong>Lectura de la configuración</strong><p id="ideaPattern"></p><p id="ideaSource" class="small muted"></p></div>';
panel.insertAdjacentElement("afterend",detail);
const modal=document.createElement("div");modal.className="chart-modal";modal.id="ideaChartModal";modal.innerHTML='<div class="chart-modal-inner"><div class="chart-modal-head"><strong id="chartModalTitle">Gráfico ampliado</strong><button class="btn ghost" type="button" id="chartModalClose">Cerrar ✕</button></div><iframe id="ideaChartLarge" title="Gráfico ampliado de TradingView" allowfullscreen></iframe></div>';document.body.appendChild(modal);
let data=null,currentRows=[];
let groupedRows=[];
const timeframeOrder=["1m","5m","15m","1h","4h","1d","1w"];
const timeframeNames={"1m":"1 minuto · Microestructura","5m":"5 minutos · Ejecución","15m":"15 minutos · Confirmación","1h":"1 hora · Estructura","4h":"4 horas · Contexto","1d":"Diario · Tendencia","1w":"Semanal · Macroestructura"};
function renderTimeframeGroups(){
 if(!data||!tfGroups)return;
 groupedRows=[];
 tfGroups.innerHTML=timeframeOrder.map(tf=>{
  const rows=(data.opportunities||[]).filter(x=>x.timeframe===tf).sort((a,b)=>new Date(b.activated_at||0)-new Date(a.activated_at||0));
  const cards=rows.map(x=>{
   const index=groupedRows.push(x)-1;
   return '<button type="button" class="timeframe-idea" data-timeframe-idea="'+index+'"><strong>'+safe(x.symbol)+' · '+safe(x.side)+'</strong><small>'+safe(x.pattern)+' · '+new Date(x.activated_at).toLocaleString("es-ES")+'</small><small>Entrada: '+fmt(x.entry_zone[0])+'–'+fmt(x.entry_zone[1])+' · Stop: '+fmt(x.invalidation)+' · Objetivo 2R: '+fmt(x.target_2r)+'</small></button>';
  }).join("");
  return '<section class="timeframe-idea-group"><div class="timeframe-idea-head"><strong>'+safe(timeframeNames[tf])+'</strong><span class="tag">'+rows.length+' '+(rows.length===1?'idea':'ideas')+'</span></div><div class="timeframe-idea-list">'+(cards||'<div class="timeframe-idea-empty">Sin oportunidades activadas en esta temporalidad. El escáner no fuerza entradas.</div>')+'</div></section>';
 }).join("");
}
tfGroups.addEventListener("click",e=>{
 const button=e.target.closest("[data-timeframe-idea]");
 if(!button)return;
 const x=groupedRows[Number(button.dataset.timeframeIdea)];
 if(!x)return;
 const selected=document.querySelector('input[name="marketTf"][value="'+x.timeframe+'"]');
 if(selected)selected.checked=true;
 window.marketSelectedTimeframe=x.timeframe;
 $("marketTimeframes").classList.add("hidden");
 $("marketResults").classList.remove("hidden");
 window.dispatchEvent(new CustomEvent("market-timeframe-change",{detail:{timeframe:x.timeframe}}));
 showIdea(x);
});

const fmt=n=>Number(n).toLocaleString("es-ES",{maximumFractionDigits:n<1?8:3});
const safe=s=>String(s??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const tfInterval={"1m":"1","5m":"5","15m":"15","1h":"60","4h":"240","1d":"D","1w":"W"};
function tvSymbol(x){
 const s=String(x.symbol||"").toUpperCase();
 if(x.source&&x.source.includes("Phemex"))return "PHEMEX:"+s;
 if(x.source&&x.source.includes("Binance"))return "BINANCE:"+s;
 const map={"^NDX":"NASDAQ:NDX","^GSPC":"SP:SPX","EURUSD=X":"FX:EURUSD","GBPUSD=X":"FX:GBPUSD","USDJPY=X":"FX:USDJPY","GC=F":"COMEX:GC1!","SI=F":"COMEX:SI1!","CL=F":"NYMEX:CL1!","BZ=F":"NYMEX:BZ1!","NG=F":"NYMEX:NG1!"};
 return map[s]||s.replace(/=X$/,"").replace(/=F$/,"");
}
function chartUrl(x){
 const symbol=tvSymbol(x),interval=tfInterval[x.timeframe]||"60";
 return "https://s.tradingview.com/widgetembed/?frameElementId=trading_idea_"+encodeURIComponent(x.id||"idea")+"&symbol="+encodeURIComponent(symbol)+"&interval="+interval+"&hidesidetoolbar=1&symboledit=0&saveimage=0&toolbarbg=%23081226&studies=[]&theme=dark&style=1&timezone=Etc%2FUTC&withdateranges=1&hideideas=1&locale=es";
}
function showIdea(x){
 $("scanList").classList.add("hidden");detail.classList.remove("hidden");
 $("ideaTitle").textContent=x.symbol+" · "+x.side;
 $("ideaMeta").textContent=x.timeframe+" · "+x.pattern+" · Activada "+new Date(x.activated_at).toLocaleString("es-ES");
 const url=chartUrl(x);
 $("ideaChartWrap").innerHTML='<iframe title="Gráfico TradingView '+safe(x.symbol)+'" src="'+safe(url)+'" loading="lazy" allowfullscreen></iframe><button type="button" class="idea-chart-hit" aria-label="Ampliar gráfico"></button>';
 $("ideaNumbers").innerHTML=[
 ["Precio actual / activación",fmt(x.price)],["Entrada de referencia",fmt(x.entry_reference)],["Zona de entrada",fmt(x.entry_zone[0])+" – "+fmt(x.entry_zone[1])],["Invalidación / stop",fmt(x.invalidation)],["Objetivo 2R",fmt(x.target_2r)],["Objetivos adicionales",Object.entries(x.targets_r||{}).filter(([k])=>k!=="2R").map(([k,v])=>k+" · "+fmt(v)).join(" / ")||"—"]
 ].map(([k,v])=>'<div class="card"><small class="muted">'+safe(k)+'</small><strong>'+safe(v)+'</strong></div>').join("");
 $("ideaPattern").textContent=x.pattern+" · "+x.side+" · La señal se ha activado según el escáner OB + OTE. La ficha es informativa; no envía órdenes.";
 $("ideaSource").textContent="Fuente: "+(x.source||"No indicada")+" · Estado: "+(x.status||"ACTIVATED")+" · Hora de activación: "+new Date(x.activated_at).toLocaleString("es-ES");
 $("ideaChartWrap").querySelector(".idea-chart-hit").onclick=()=>openLargeChart(x,url);
 detail.scrollIntoView({behavior:"smooth",block:"start"});
}
function openLargeChart(x,url){$("chartModalTitle").textContent=x.symbol+" · "+x.timeframe+" · Gráfico ampliado";$("ideaChartLarge").src=url+"&hide_top_toolbar=0&allow_symbol_change=1";modal.classList.add("open");}
$("ideaBack").onclick=()=>{detail.classList.add("hidden");$("scanList").classList.remove("hidden");panel.scrollIntoView({behavior:"smooth",block:"start"});};
$("chartModalClose").onclick=()=>{modal.classList.remove("open");$("ideaChartLarge").src="";};
modal.addEventListener("click",e=>{if(e.target===modal){modal.classList.remove("open");$("ideaChartLarge").src="";}});
function render(){
 if(!data)return;
 renderTimeframeGroups();
 const tf=window.marketSelectedTimeframe||"all";
 currentRows=(data.opportunities||[]).filter(x=>tf==="all"||x.timeframe===tf).sort((a,b)=>new Date(b.activated_at||0)-new Date(a.activated_at||0));
 $("scanStats").innerHTML='<div class="card"><strong>'+data.symbols_scanned+'</strong><small>Activos revisados</small></div><div class="card"><strong>'+data.frames_scanned+'</strong><small>Marcos revisados</small></div><div class="card"><strong>'+currentRows.length+'</strong><small>Ideas en '+safe(tf)+'</small></div>';
 const scanAge=Date.now()-new Date(data.updated_at).getTime();$("scanStatus").className=scanAge>600000?"notice danger":"notice";$("scanStatus").textContent="Último escaneo: "+new Date(data.updated_at).toLocaleString("es-ES")+" · hace "+Math.max(0,Math.floor(scanAge/60000))+" min · "+data.universe+" · Binance: "+(data.binance_symbols_scanned||0)+" · Phemex: "+(data.phemex_symbols_scanned||0)+" · "+(data.errors?.length||0)+" errores de lectura.";
 if(!currentRows.length){$("scanList").innerHTML='<div class="empty">No hay configuraciones activadas en esta temporalidad. El estratega no fuerza entradas.</div>';detail.classList.add("hidden");$("scanList").classList.remove("hidden");return;}
 $("scanList").innerHTML=currentRows.map((x,i)=>'<article class="item idea-card" role="button" tabindex="0" data-idea="'+i+'"><div class="item-head"><div><strong>'+safe(x.symbol)+' · '+safe(x.side)+'</strong><div class="small muted">'+safe(x.timeframe)+' · '+safe(x.pattern)+'</div></div><span class="tag">'+new Date(x.activated_at).toLocaleTimeString("es-ES")+'</span></div><p>Entrada: '+fmt(x.entry_zone[0])+' – '+fmt(x.entry_zone[1])+' · Stop: '+fmt(x.invalidation)+' · Objetivo 2R: '+fmt(x.target_2r)+'</p><div class="small muted">'+new Date(x.activated_at).toLocaleString("es-ES")+' · '+safe(x.source)+'</div><div class="small good" style="margin-top:7px">Abrir ficha y gráfico →</div></article>').join("");
}
$("scanList").addEventListener("click",e=>{const card=e.target.closest("[data-idea]");if(card)showIdea(currentRows[Number(card.dataset.idea)]);});
$("scanList").addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){const card=e.target.closest("[data-idea]");if(card){e.preventDefault();showIdea(currentRows[Number(card.dataset.idea)]);}}});
async function load(){try{const r=await fetch("./data/opportunities.json?ts="+Date.now(),{cache:"no-store"});if(!r.ok)throw new Error("HTTP "+r.status);data=await r.json();render();}catch(e){$("scanStatus").className="notice danger";$("scanStatus").textContent="No se ha podido cargar el escáner: "+e.message+". El análisis automático aún no ha publicado datos.";}}
window.addEventListener("market-timeframe-change",()=>{detail.classList.add("hidden");$("scanList").classList.remove("hidden");render();});
load();setInterval(load,60000);
})();
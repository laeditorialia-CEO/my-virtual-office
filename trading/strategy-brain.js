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
.idea-detail{margin-top:12px}.idea-chart-wrap{position:relative;overflow:hidden;border:1px solid var(--line);border-radius:12px;background:#081326;min-height:0}.idea-visual{display:block;width:100%;height:auto;cursor:zoom-in}.idea-visual svg{display:block;width:100%;height:auto}.idea-chart-hit{position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent;cursor:zoom-in}.idea-detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.idea-detail-grid .card{min-width:0}.chart-modal{position:fixed;inset:0;z-index:99999;background:#020812ed;padding:12px;display:none;align-items:center;justify-content:center}.chart-modal.open{display:flex}.chart-modal-inner{width:min(1400px,100%);height:min(92vh,950px);background:#081326;border:1px solid #45698f;border-radius:14px;overflow:hidden;display:flex;flex-direction:column}.chart-modal-head{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;gap:8px}.chart-modal-image{width:100%;height:100%;overflow:auto;display:flex;align-items:center;justify-content:center;padding:10px}.chart-modal-image svg{display:block;width:100%;height:auto;max-height:100%;object-fit:contain}@media(max-width:600px){.idea-chart-wrap{min-height:0}.idea-detail-grid{grid-template-columns:1fr}.chart-modal{padding:5px}.chart-modal-inner{height:96vh}}`;
document.head.appendChild(style);
const detail=document.createElement("section");detail.id="scanIdeaDetail";detail.className="panel idea-detail hidden";detail.innerHTML='<div class="sectionhead"><div><div class="eyebrow">FICHA VISUAL · TRADING INTELLIGENCE</div><h3 id="ideaTitle">Idea de trading</h3><p id="ideaMeta" class="small muted"></p></div><button type="button" class="btn ghost" id="ideaBack">← Volver a ideas</button></div><div id="ideaChartWrap" class="idea-chart-wrap"><div class="empty">Preparando imagen de la idea…</div></div><p class="small muted">Imagen esquemática de la configuración. Tócala para ampliarla; no abre una cotización ni un gráfico externo.</p><div id="ideaNumbers" class="idea-detail-grid"></div><div class="item" style="margin-top:10px"><strong>Lectura de la configuración</strong><p id="ideaPattern"></p><p id="ideaSource" class="small muted"></p></div>';
panel.insertAdjacentElement("afterend",detail);
const modal=document.createElement("div");modal.className="chart-modal";modal.id="ideaChartModal";modal.innerHTML='<div class="chart-modal-inner"><div class="chart-modal-head"><strong id="chartModalTitle">Imagen ampliada de la idea</strong><button class="btn ghost" type="button" id="chartModalClose">Cerrar ✕</button></div><div id="ideaImageLarge" class="chart-modal-image"></div></div>';document.body.appendChild(modal);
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
function ideaImageSvg(x){
 const side=String(x.side||"").toUpperCase(),isLong=side==="LONG";
 const entry=Array.isArray(x.entry_zone)?x.entry_zone:[x.entry_reference,x.entry_reference];
 const ob=Array.isArray(x.ob_zone)?x.ob_zone:null,ote=Array.isArray(x.ote_zone)?x.ote_zone:null;
 const lo=Number(entry[0]),hi=Number(entry[1]),stop=Number(x.invalidation),price=Number(x.price);
 const targets=Object.entries(x.targets_r||{}).filter(([,v])=>Number.isFinite(Number(v))).sort((a,b)=>Number(a[0].replace("R",""))-Number(b[0].replace("R","")));
 const levels=[lo,hi,stop,price,...targets.map(([,v])=>Number(v)),...(ob||[]),...(ote||[])].filter(Number.isFinite);
 let min=Math.min(...levels),max=Math.max(...levels);if(!(max>min)){min-=1;max+=1;}
 const pad=(max-min)*.16;min-=pad;max+=pad;
 const y=v=>Math.max(92,Math.min(448,92+(max-Number(v))/(max-min)*356));
 const fmt=n=>Number(n).toLocaleString("es-ES",{maximumFractionDigits:Number(n)<1?8:6});
 const zone=(z,label,color,opacity)=>{if(!z||z.length!==2||!z.every(v=>Number.isFinite(Number(v))))return "";const top=Math.min(y(z[0]),y(z[1])),h=Math.max(5,Math.abs(y(z[0])-y(z[1])));return '<rect x="72" y="'+top+'" width="658" height="'+h+'" rx="5" fill="'+color+'" opacity="'+opacity+'" stroke="'+color+'" stroke-width="2"/><text x="88" y="'+Math.max(108,Math.min(440,top+Math.min(h/2,18)))+'" fill="'+color+'" font-size="16" font-weight="700">'+label+' · '+safe(fmt(Math.min(...z)))+' – '+safe(fmt(Math.max(...z)))+'</text>';};
 const targetLines=targets.map(([r,v])=>'<line x1="72" y1="'+y(v)+'" x2="730" y2="'+y(v)+'" stroke="#52d69a" stroke-width="'+(r==="2R"?3:1.5)+'" stroke-dasharray="'+(r==="2R"?"0":"7 7")+'"/><text x="748" y="'+(y(v)+5)+'" fill="#79e3ad" font-size="18" font-weight="'+(r==="2R"?"700":"500")+'">'+safe(r)+' · '+safe(fmt(v))+'</text>').join("");
 const stopY=y(stop),entryY=y((lo+hi)/2),priceY=y(price);
 const path=isLong?'M 105 '+(priceY+24)+' C 220 '+(priceY+18)+', 250 '+(entryY-65)+', 365 '+entryY+' S 500 '+(entryY-16)+', 575 '+(y(targets.find(t=>t[0]==="2R")?.[1]??price)-22):'M 105 '+(priceY-24)+' C 220 '+(priceY-18)+', 250 '+(entryY+65)+', 365 '+entryY+' S 500 '+(entryY+16)+', 575 '+(y(targets.find(t=>t[0]==="2R")?.[1]??price)+22);
 const setup=String(x.pattern||"").toLowerCase().includes("ruptura")?"RUPTURA OB MENOR → RETESTEO OB / OTE → RECHAZO → CONTINUACIÓN":"CONFLUENCIA OB + OTE → RECHAZO → CONTINUACIÓN";
 const zonesReady=!!(ob&&ote);
 return '<div class="idea-visual"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 620" role="img" aria-label="Imagen de la idea '+safe(x.symbol)+' '+side+'"><defs><linearGradient id="ideaBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#102844"/><stop offset="1" stop-color="#071426"/></linearGradient><marker id="ideaArrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0 0 L0 6 L9 3 z" fill="'+(isLong?"#65dfa5":"#ff8b9b")+'"/></marker></defs><rect width="1000" height="620" rx="18" fill="url(#ideaBg)"/><text x="48" y="58" fill="#eef5ff" font-size="34" font-weight="800">'+safe(x.symbol)+' · '+side+'</text><text x="50" y="91" fill="#9fb7d2" font-size="20">'+safe(x.timeframe)+' · '+safe(x.pattern)+'</text><rect x="780" y="30" width="170" height="48" rx="12" fill="'+(isLong?"#174a3a":"#542b39")+'"/><text x="865" y="61" fill="#fff" font-size="19" font-weight="700" text-anchor="middle">'+(isLong?"SESGO ALCISTA":"SESGO BAJISTA")+'</text><line x1="72" y1="92" x2="72" y2="466" stroke="#4b6685" stroke-width="2"/><line x1="72" y1="466" x2="730" y2="466" stroke="#4b6685" stroke-width="2"/><text x="72" y="500" fill="#91a9c5" font-size="16">ESQUEMA DE PRECIO · ZONAS CALCULADAS POR EL ESCÁNER</text>'+zone(ote,"OTE","#62b8ff",.17)+zone(ob,"ORDER BLOCK","#c58cff",.24)+'<rect x="72" y="'+Math.min(y(lo),y(hi))+'" width="658" height="'+Math.max(8,Math.abs(y(lo)-y(hi)))+'" rx="5" fill="#f3c969" opacity=".34" stroke="#f3c969" stroke-width="2"/><text x="90" y="'+(Math.min(y(lo),y(hi))+18)+'" fill="#ffe09a" font-size="17" font-weight="700">ENTRADA · '+safe(fmt(lo))+' – '+safe(fmt(hi))+'</text><line x1="72" y1="'+stopY+'" x2="730" y2="'+stopY+'" stroke="#ff7f91" stroke-width="2.5" stroke-dasharray="9 6"/><text x="748" y="'+(stopY+5)+'" fill="#ff9aa8" font-size="18" font-weight="700">STOP · '+safe(fmt(stop))+'</text>'+targetLines+'<line x1="72" y1="'+priceY+'" x2="730" y2="'+priceY+'" stroke="#8eb4df" stroke-width="1.5" stroke-dasharray="4 7"/><text x="748" y="'+(priceY+5)+'" fill="#b9d6f5" font-size="17">Precio · '+safe(fmt(price))+'</text><path d="'+path+'" fill="none" stroke="'+(isLong?"#65dfa5":"#ff8b9b")+'" stroke-width="7" stroke-linecap="round" marker-end="url(#ideaArrow)" opacity=".9"/><rect x="48" y="526" width="904" height="66" rx="12" fill="#132c49" stroke="#355575"/><text x="68" y="552" fill="#f5d58b" font-size="17" font-weight="700">'+(zonesReady?"OB y OTE reales · calculados por señal":"Esperando nuevo escaneo para cargar OB y OTE exactos")+'</text><text x="68" y="578" fill="#d2e0ef" font-size="16">'+safe(setup)+'</text></svg></div>';
}
function showIdea(x){
 $("scanList").classList.add("hidden");detail.classList.remove("hidden");
 $("ideaTitle").textContent=x.symbol+" · "+String(x.side||"").toUpperCase();
 $("ideaMeta").textContent=x.timeframe+" · "+x.pattern+" · Activada "+new Date(x.activated_at).toLocaleString("es-ES");
 const svg=ideaImageSvg(x);
 $("ideaChartWrap").innerHTML=svg+'<button type="button" class="idea-chart-hit" aria-label="Ampliar imagen de la idea"></button>';
 $("ideaNumbers").innerHTML=[
 ["Precio de referencia",fmt(x.price)],["Entrada de referencia",fmt(x.entry_reference)],["Zona de entrada",fmt(x.entry_zone[0])+" – "+fmt(x.entry_zone[1])],["Invalidación / stop",fmt(x.invalidation)],["Objetivo 2R",fmt(x.target_2r)],["Objetivos adicionales",Object.entries(x.targets_r||{}).filter(([k])=>k!=="2R").map(([k,v])=>k+" · "+fmt(v)).join(" / ")||"—"]
 ].map(([k,v])=>'<div class="card"><small class="muted">'+safe(k)+'</small><strong>'+safe(v)+'</strong></div>').join("");
 const isBreak=String(x.pattern||"").toLowerCase().includes("ruptura");
 $("ideaPattern").textContent=isBreak
  ?"Ruptura de OB menor, retesteo de la zona OB/OTE 0,60–0,70, rechazo y continuación en "+String(x.side||"").toUpperCase()+"."
  :"Confluencia de OB y OTE 0,60–0,70, rechazo y continuación en "+String(x.side||"").toUpperCase()+".";
 $("ideaSource").textContent="Fuente: "+(x.source||"No indicada")+" · Estado: "+(x.status||"ACTIVATED")+" · Activación: "+new Date(x.activated_at).toLocaleString("es-ES");
 $("ideaChartWrap").querySelector(".idea-chart-hit").onclick=()=>openLargeImage(x,svg);
 detail.scrollIntoView({behavior:"smooth",block:"start"});
}
function openLargeImage(x,svg){
 $("chartModalTitle").textContent=x.symbol+" · "+x.timeframe+" · Imagen de la idea";
 $("ideaImageLarge").innerHTML=svg;modal.classList.add("open");
}
$("ideaBack").onclick=()=>{detail.classList.add("hidden");$("scanList").classList.remove("hidden");panel.scrollIntoView({behavior:"smooth",block:"start"});};
$("chartModalClose").onclick=()=>{modal.classList.remove("open");$("ideaImageLarge").innerHTML="";};
modal.addEventListener("click",e=>{if(e.target===modal){modal.classList.remove("open");$("ideaImageLarge").innerHTML="";}});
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
(() => {
"use strict";
const $=id=>document.getElementById(id);
const panel=document.createElement("section");panel.className="panel";panel.id="strategyBrain";panel.style.marginTop="12px";
panel.innerHTML='<div class="sectionhead"><div><h3>Escáner estratega · OB + OTE</h3><p class="muted small">Top 20 · muestra histórica agregada entre contratos Phemex; desempate por R:R</p></div><span class="tag">SOLO ANÁLISIS</span></div><div class="market-metric" id="scanStats"><div class="card"><strong>—</strong><small>Activos revisados</small></div><div class="card"><strong>—</strong><small>Marcos revisados</small></div><div class="card"><strong>—</strong><small>Ideas que cumplen el ranking</small></div></div><div id="scanStatus" class="notice">Cargando el último escaneo automático…</div><div class="small muted">Máximo 20 ideas por selección. Solo se admiten estrategias con 30 resultados cerrados; la probabilidad se agrupa entre contratos Phemex para patrón, temporalidad de ejecución y dirección. Solo se incluyen operaciones activas que superan la compuerta 4H/1H → 15m → 5m/1m y cuya estrategia tiene al menos 30 resultados cerrados.</div><div id="scanList" class="list"><div class="empty">Esperando datos del escáner.</div></div><div class="item" style="margin-top:12px"><strong>Historial de operaciones completadas del Top 20</strong><div id="top20HistoryList" class="list" style="margin-top:8px"><div class="empty">Todavía no hay operaciones Top 20 completadas.</div></div></div><p class="small muted">El ranking usa la tasa de acierto observada para el mismo patrón, temporalidad y dirección; en empate, prioriza el mayor R:R. Solo incluye muestras de al menos 30 resultados cuantificados. No se envían órdenes.</p><details><summary><strong>Reglas aplicadas</strong></summary><ul class="small muted"><li>OB y OTE se dibujan como zonas independientes, con colores y etiquetas propios: violeta para OB y azul para OTE.</li><li>Patrón 1: confluencia OB/OTE y vela de rechazo.</li><li>Patrón 2: ruptura de OB menor, retesteo del movimiento y rechazo en zona OTE.</li><li>Solo 5m/1m ejecutan señales; 4H/1H deben estar alineados y 15m debe confirmar mediante BOS o barrido de liquidez.</li><li>El Stop Loss debe quedar más allá del extremo de invalidación de la estructura menor; el analista decide el lado exacto según el contexto (no se fija automáticamente una regla única para LONG/SHORT). Los resultados son heurísticos y requieren verificación antes de cualquier decisión.</li></ul></details>';
document.querySelector("#marketResultsPanel")?.prepend(panel);
const tfGroups=document.createElement("div");tfGroups.id="timeframeIdeaGroups";tfGroups.className="timeframe-idea-groups";$("scanList")?.insertAdjacentElement("beforebegin",tfGroups);tfGroups.classList.add("hidden");

const style=document.createElement("style");style.textContent=`
.idea-card{cursor:pointer;transition:border-color .15s,transform .15s}.idea-card:hover{border-color:var(--cyan);transform:translateY(-1px)}
.timeframe-idea-groups{display:grid;gap:12px;margin-top:14px}.timeframe-idea-group{border:1px solid var(--line);border-radius:12px;background:#0d1d35;padding:12px}.timeframe-idea-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}.timeframe-idea-head strong{font-size:14px}.timeframe-idea-list{display:grid;gap:7px}.timeframe-idea{width:100%;text-align:left;color:var(--ink);background:#142946;border:1px solid var(--line);border-radius:9px;padding:10px;cursor:pointer}.timeframe-idea:hover{border-color:var(--cyan);background:#193653}.timeframe-idea strong{display:block}.timeframe-idea small{display:block;color:var(--muted);margin-top:3px}.timeframe-idea-empty{padding:10px;border:1px dashed #3a587c;border-radius:9px;color:var(--muted);font-size:12px}
.idea-detail{margin-top:12px}.idea-chart-wrap{position:relative;overflow:hidden;border:1px solid var(--line);border-radius:12px;background:#081326;min-height:0}.idea-visual{display:block;width:100%;height:auto;cursor:zoom-in}.idea-visual svg{display:block;width:100%;height:auto}.idea-chart-hit{position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent;cursor:zoom-in}.idea-detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.idea-detail-grid .card{min-width:0}.chart-modal{position:fixed;inset:0;z-index:99999;background:#020812ed;padding:12px;display:none;align-items:center;justify-content:center}.chart-modal.open{display:flex}.chart-modal-inner{width:min(1400px,100%);height:min(92vh,950px);background:#081326;border:1px solid #45698f;border-radius:14px;overflow:hidden;display:flex;flex-direction:column}.chart-modal-head{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;gap:8px}.chart-modal-image{width:100%;height:100%;overflow:auto;display:flex;align-items:center;justify-content:center;padding:10px}.chart-modal-image svg{display:block;width:100%;height:auto;max-height:100%;object-fit:contain}@media(max-width:600px){.idea-chart-wrap{min-height:0}.idea-detail-grid{grid-template-columns:1fr}.chart-modal{padding:5px}.chart-modal-inner{height:96vh}}`;
document.head.appendChild(style);
const detail=document.createElement("section");detail.id="scanIdeaDetail";detail.className="panel idea-detail hidden";detail.innerHTML='<div class="sectionhead"><div><div class="eyebrow">FICHA VISUAL · TRADING INTELLIGENCE</div><h3 id="ideaTitle">Idea de trading</h3><p id="ideaMeta" class="small muted"></p></div><button type="button" class="btn ghost" id="ideaBack">← Volver a ideas</button></div><div id="ideaChartWrap" class="idea-chart-wrap"><div class="empty">Preparando imagen de la idea…</div></div><p class="small muted">Gráfico OHLC con OB, OTE, SMA 20/50, Stop Loss y Take Profits claramente identificados. Tócala para ampliarla; no abre una cotización ni un gráfico externo.</p><div id="ideaNumbers" class="idea-detail-grid"></div><div id="ideaTrackingAction" class="item" style="margin-top:10px"></div><div class="item" style="margin-top:10px"><strong>Lectura de la configuración</strong><p id="ideaPattern"></p><p id="ideaSource" class="small muted"></p></div>';
panel.insertAdjacentElement("afterend",detail);
const modal=document.createElement("div");modal.className="chart-modal";modal.id="ideaChartModal";modal.innerHTML='<div class="chart-modal-inner"><div class="chart-modal-head"><strong id="chartModalTitle">Imagen ampliada de la idea</strong><button class="btn ghost" type="button" id="chartModalClose">Cerrar ✕</button></div><div id="ideaImageLarge" class="chart-modal-image"></div></div>';document.body.appendChild(modal);
let data=null,currentRows=[];
let groupedRows=[];
function rankBestIdeas(rows){
 const qualified=(rows||[]).map(x=>{
  const st=window.getTradingStrategyStats?window.getTradingStrategyStats(x.pattern,x.timeframe,String(x.side||"").toLowerCase()):{sample_size:0};
  const key=[x.asset_class||"crypto",String(x.symbol||"").toUpperCase(),x.pattern,x.timeframe,String(x.side||"").toLowerCase()].join("|");
  const strategyKey=["strategy",x.pattern,x.timeframe,String(x.side||"").toLowerCase()].join("|");
  const bt=data?.backtest_stats?.[strategyKey]||null;
  const liveSample=Number(st?.sample_size||0),liveWin=Number(st?.win_rate),liveRR=Number(st?.realized_rr),liveExp=Number(st?.average_r);
  const useLive=liveSample>=30&&Number.isFinite(liveWin)&&Number.isFinite(liveRR)&&liveRR>0&&Number.isFinite(liveExp);
  const sample=useLive?liveSample:Number(bt?.sample_size||0);
  const winRate=useLive?liveWin:Number(bt?.win_rate),rr=useLive?liveRR:Number(bt?.realized_rr),expectancy=useLive?liveExp:Number(bt?.average_r);
  return {x,st,sample,winRate,rr,expectancy,rankSource:useLive?"live":"backtest"};
 }).filter(v=>{
  const x=v.x,entry=Array.isArray(x.entry_zone)?x.entry_zone.map(Number):[Number(x.entry_reference),Number(x.entry_reference)];
  const stop=Number(x.invalidation),target=Number(x.targets_r?.["2R"]??x.target_2r),side=String(x.side||"").toLowerCase();
  const levelsValid=entry.length===2&&entry.every(n=>Number.isFinite(n)&&n>0)&&Number.isFinite(stop)&&stop>0&&Number.isFinite(target)&&target>0&&
   (side==="long"?stop<Math.min(...entry)&&target>Math.max(...entry):side==="short"?stop>Math.max(...entry)&&target<Math.min(...entry):false);
  return x.mtf_gate?.passed===true&&levelsValid&&["watching","triggered","activated","active"].includes(String(x.dbStatus||x.status||"watching").toLowerCase())&&v.sample>=30&&Number.isFinite(v.winRate)&&v.winRate>=0&&v.winRate<=100&&Number.isFinite(v.expectancy)&&v.expectancy>0&&Number.isFinite(v.rr)&&v.rr>0;
 });
 // Prioridad estricta: mayor probabilidad; desempate por R:R realizado y, si persiste el empate, activación más reciente.
 qualified.sort((a,b)=>b.winRate-a.winRate||b.rr-a.rr||new Date(b.x.activated_at||0)-new Date(a.x.activated_at||0));
 const seen=new Set();
 const unique=qualified.filter(v=>{const key=[v.x.asset_class||"crypto",v.x.symbol,v.x.timeframe,String(v.x.side||"").toLowerCase(),v.x.pattern].join("|");if(seen.has(key))return false;seen.add(key);return true;});
 return unique.slice(0,20).map(v=>({...v.x,_rankWinRate:v.winRate,_rankSample:v.sample,_rankRR:v.rr,_rankExpectancy:v.expectancy,_rankSource:v.rankSource}));
}
function renderTimeframeGroups(){
 if(!data||!tfGroups)return;
 const selectedTf=window.marketSelectedTimeframe;
 if(!selectedTf||selectedTf==="all"){tfGroups.classList.add("hidden");return;}
 tfGroups.classList.remove("hidden");
 groupedRows=[];
 tfGroups.innerHTML=timeframeOrder.filter(tf=>tf===selectedTf).map(tf=>{
  const candidates=(data.opportunities||[]).filter(x=>x.timeframe===tf);
  const validated=rankBestIdeas(candidates);
   const rows=validated;
  const cards=rows.map((x,rank)=>{
   const index=groupedRows.push(x)-1;
   const metrics=tradeMetrics(x),targetSummary=metrics.targets.map(t=>t.label+': '+fmt(t.value)+' · movimiento '+pct(t.reward)+' · R:R 1:'+(t.rr===null?'—':t.rr.toFixed(2))).join(' | ');
   const isValidated=Number.isFinite(Number(x._rankWinRate))&&Number(x._rankSample)>=30;
   const statusLine=isValidated?((x._rankSource==='live'?'Acierto real Top 20: ':'Backtest OHLC agregado Phemex: ')+x._rankWinRate.toFixed(1)+'% (n='+x._rankSample+') · R:R 1:'+Number(x._rankRR).toFixed(2)+' · expectativa '+Number(x._rankExpectancy).toFixed(2)+'R/op'):'CANDIDATA · Probabilidad histórica no validada · R:R objetivo 1:'+Number(x.rr??x.risk_reward).toFixed(2);
   return '<button type="button" class="timeframe-idea" data-timeframe-idea="'+index+'" ><strong>#'+(rank+1)+' · '+safe(x.symbol)+' · '+safe(x.side)+'</strong><small>'+safe(x.pattern)+' · '+new Date(x.activated_at).toLocaleString("es-ES")+'</small><small>Entrada: '+fmt(x.entry_reference??(Array.isArray(x.entry_zone)?(Number(x.entry_zone[0])+Number(x.entry_zone[1]))/2:x.price))+' · SL: '+fmt(x.invalidation)+' · distancia entrada→SL: '+pct(metrics.risk)+'</small><small>Take Profits: '+safe(targetSummary||'Sin objetivos')+'</small><small>'+safe(statusLine)+'</small></button>';
  }).join("");
  return '<section class="timeframe-idea-group"><div class="timeframe-idea-head"><strong>'+safe(timeframeNames[tf])+'</strong><span class="tag">'+rows.length+' '+(rows.length===1?'idea':'ideas')+'</span></div><div class="timeframe-idea-list">'+(cards||'<div class="timeframe-idea-empty">No hay ideas con al menos 30 muestras históricas de backtest o resultados reales en esta temporalidad. No se rellenan puestos con probabilidades inventadas.</div>')+'</div></section>';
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
function tradeMetrics(x){
 const entry=Number(x.entry_reference??(Array.isArray(x.entry_zone)?(Number(x.entry_zone[0])+Number(x.entry_zone[1]))/2:NaN));
 const stop=Number(x.invalidation),risk=Number.isFinite(entry)&&entry!==0&&Number.isFinite(stop)?Math.abs(entry-stop)/Math.abs(entry)*100:null;
 const targets=Object.entries(x.targets_r||{}).filter(([,v])=>Number.isFinite(Number(v))).map(([label,value])=>{
  const reward=Number.isFinite(entry)&&entry!==0?Math.abs(Number(value)-entry)/Math.abs(entry)*100:null;
  return {label,value:Number(value),reward,rr:risk&&reward!==null?reward/risk:null};
 });
 return {entry,risk,targets};
}
function pct(v){return v===null||!Number.isFinite(v)?"—":v.toFixed(2)+"%";}
function ideaImageSvg(x){
 const side=String(x.side||"").toUpperCase(),isLong=side==="LONG";
 const entry=Array.isArray(x.entry_zone)?x.entry_zone:[x.entry_reference,x.entry_reference];
 const ob=Array.isArray(x.ob_zone)?x.ob_zone:null,ote=Array.isArray(x.ote_zone)?x.ote_zone:null;
 const candles=Array.isArray(x.chart_candles)?x.chart_candles.filter(c=>[c.o,c.h,c.l,c.c].every(v=>Number.isFinite(Number(v)))):[];
 const lo=Number(entry[0]),hi=Number(entry[1]),stop=Number(x.invalidation),price=Number(x.price);
 const targets=Object.entries(x.targets_r||{}).filter(([,v])=>Number.isFinite(Number(v))).sort((a,b)=>Number(a[0].replace("R",""))-Number(b[0].replace("R","")));
 const primary=targets.find(([r])=>r==="2R")||targets[0]||null;
 // La escala principal se centra en la estructura y el riesgo de esta operación.
 // Los objetivos lejanos se muestran en una escala secundaria para no aplastar las velas.
 const focus=[lo,hi,stop,price,...(primary?[Number(primary[1])]:[]),...(ob||[]),...(ote||[]),...candles.flatMap(c=>[Number(c.h),Number(c.l)])].filter(Number.isFinite);
 let min=Math.min(...focus),max=Math.max(...focus);if(!(max>min)){min-=1;max+=1;}const pad=(max-min)*.13;min-=pad;max+=pad;
 const top=132,bottom=548,left=68,right=790,labelX=850,y=v=>bottom-(Number(v)-min)/(max-min)*(bottom-top);
 const fmt=n=>Number(n).toLocaleString("es-ES",{maximumFractionDigits:Number(n)<1?8:6});
 const grid=Array.from({length:6},(_,i)=>{const yy=top+i*(bottom-top)/5,val=max-i*(max-min)/5;return '<line x1="'+left+'" y1="'+yy+'" x2="'+right+'" y2="'+yy+'" stroke="#29405a" stroke-width="1"/><text x="800" y="'+(yy+4)+'" fill="#9db0c7" font-size="11">'+fmt(val)+'</text>';}).join("");
 const step=(right-left)/Math.max(candles.length,1),cw=Math.max(3,Math.min(10,step*.62));
 const candleSvg=candles.map((c,i)=>{const cx=left+step*(i+.5),up=Number(c.c)>=Number(c.o),color=up?"#26a69a":"#ef5350",yo=y(c.o),yc=y(c.c),body=Math.max(1.6,Math.abs(yc-yo));return '<line x1="'+cx+'" y1="'+y(c.h)+'" x2="'+cx+'" y2="'+y(c.l)+'" stroke="'+color+'" stroke-width="1.5"/><rect x="'+(cx-cw/2)+'" y="'+Math.min(yo,yc)+'" width="'+cw+'" height="'+body+'" fill="'+color+'"/>';}).join("");
 const sma=period=>candles.map((c,i)=>{if(i+1<period)return null;const avg=candles.slice(i-period+1,i+1).reduce((a,v)=>a+Number(v.c),0)/period;return{x:left+step*(i+.5),y:y(avg)};}).filter(Boolean);
 const maSvg=(arr,color)=>arr.length>1?'<polyline points="'+arr.map(p=>p.x+','+p.y).join(" ")+'" fill="none" stroke="'+color+'" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>':"";
 const maLines=maSvg(sma(20),"#f5c451")+maSvg(sma(50),"#d28cff");
 const zone=(z,label,color,opacity,offset)=>{if(!z||z.length!==2||!z.every(v=>Number.isFinite(Number(v))))return "";const a=y(Math.max(...z)),b=y(Math.min(...z)),yy=Math.min(a,b),hh=Math.max(4,Math.abs(a-b));return '<rect x="'+left+'" y="'+yy+'" width="'+(right-left)+'" height="'+hh+'" fill="'+color+'" opacity="'+opacity+'" stroke="'+color+'" stroke-width="1.8"/><rect x="'+(left+8+offset)+'" y="'+(yy+3)+'" width="'+(label==="OB · ORDER BLOCK"?142:120)+'" height="18" rx="4" fill="#07111f" opacity=".96" stroke="'+color+'"/><text x="'+(left+14+offset)+'" y="'+(yy+16)+'" fill="'+color+'" font-size="11" font-weight="800">'+label+'</text>';};
 const lines=[];
 if(Number.isFinite(stop))lines.push({name:"STOP LOSS",value:stop,color:"#ff8798",dash:"7 4"});
 if(Number.isFinite(lo)&&Number.isFinite(hi))lines.push({name:"ENTRADA",value:(lo+hi)/2,color:"#ffd27a",dash:"4 3"});
 if(Number.isFinite(price))lines.push({name:"PRECIO",value:price,color:"#e5edf7",dash:"2 4"});
 if(primary)lines.push({name:"TP "+primary[0],value:Number(primary[1]),color:"#69dfa4",dash:"6 4"});
 const placed=lines.map(v=>({...v,actualY:y(v.value),labelY:y(v.value)})).sort((a,b)=>a.actualY-b.actualY);
 const gap=22;for(let i=1;i<placed.length;i++)placed[i].labelY=Math.max(placed[i].labelY,placed[i-1].labelY+gap);
 if(placed.length){const overflow=placed[placed.length-1].labelY-(bottom-5);if(overflow>0)placed.forEach(p=>p.labelY-=overflow);const under=top+5-placed[0].labelY;if(under>0)placed.forEach(p=>p.labelY+=under);}
 const opLines=placed.map(p=>'<line x1="'+left+'" y1="'+p.actualY+'" x2="'+right+'" y2="'+p.actualY+'" stroke="'+p.color+'" stroke-width="'+(p.name==="ENTRADA"?2.1:1.6)+'" stroke-dasharray="'+p.dash+'"/><path d="M '+(right+2)+' '+p.actualY+' L '+(labelX-5)+' '+p.labelY+'" stroke="'+p.color+'" stroke-width="1.2" fill="none"/><text x="'+labelX+'" y="'+(p.labelY+4)+'" fill="'+p.color+'" font-size="12" font-weight="800">'+p.name+' '+fmt(p.value)+'</text>').join("");
 const setup=String(x.pattern||"").toLowerCase().includes("ruptura")?"RUPTURA OB MENOR → RETESTEO → RECHAZO → CONTINUACIÓN":"OB + OTE → RECHAZO → CONTINUACIÓN";
 const status=candles.length?"OHLC · "+candles.length+" VELAS · "+safe(x.timeframe):"SIN HISTÓRICO OHLC";
 const otherTargets=targets.filter(([r])=>!primary||r!==primary[0]);
 const ladder=otherTargets.map(([r,v],i)=>'<text x="'+(48+i*220)+'" y="653" fill="#79e3ad" font-size="13" font-weight="700">'+r+' · '+fmt(v)+'</text>').join("");
 const targetRows=otherTargets.length?'<text x="48" y="630" fill="#a9bdd1" font-size="12" font-weight="700">OBJETIVOS ADICIONALES</text>'+ladder:'<text x="48" y="646" fill="#a9bdd1" font-size="12">No hay objetivos adicionales registrados.</text>';
 const zones=zone(ote,"OTE · 0,62–0,705","#54a9ff",.20,0)+zone(ob,"OB · ORDER BLOCK","#c084fc",.30,148);
 return '<div class="idea-visual"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 710" role="img" aria-label="Gráfico específico '+safe(x.symbol)+' '+side+' '+safe(x.timeframe)+'"><defs><linearGradient id="ideaBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#101d2d"/><stop offset="1" stop-color="#08111d"/></linearGradient></defs><rect width="1000" height="710" rx="14" fill="url(#ideaBg)"/><text x="38" y="43" fill="#f1f5f9" font-size="27" font-weight="800">'+safe(x.symbol)+' · '+side+'</text><text x="40" y="70" fill="#a7b6c8" font-size="15">'+safe(x.timeframe)+' · '+safe(x.pattern)+'</text><text x="40" y="96" fill="#8fa8c3" font-size="12">'+status+' · ESCALA AJUSTADA A LA OPERACIÓN</text><rect x="38" y="112" width="924" height="456" rx="7" fill="#0b1522" stroke="#293b50"/>'+grid+zones+candleSvg+maLines+opLines+'<rect x="38" y="580" width="924" height="94" rx="8" fill="#13243a" stroke="#2b4562"/>'+targetRows+'<text x="48" y="694" fill="#c6d3e2" font-size="11">'+setup+' · SMA 20/50 · OB violeta · OTE azul · SL por estructura menor</text></svg></div>';
}
function showIdea(x){
 $("scanList").classList.add("hidden");tfGroups.classList.add("hidden");detail.classList.remove("hidden");
 $("ideaTitle").textContent=x.symbol+" · "+String(x.side||"").toUpperCase();
 $("ideaMeta").textContent=x.timeframe+" · "+x.pattern+" · Activada "+new Date(x.activated_at).toLocaleString("es-ES");
 const svg=ideaImageSvg(x);
 $("ideaChartWrap").innerHTML=svg+'<button type="button" class="idea-chart-hit" aria-label="Ampliar imagen de la idea"></button>';
 const closes=(x.chart_candles||[]).map(c=>Number(c.c));
 const avg=n=>closes.length>=n?closes.slice(-n).reduce((a,b)=>a+b,0)/n:null;
 const ma20v=avg(20),ma50v=avg(50),isLong=String(x.side).toUpperCase()==="LONG";
 const maRead=ma20v===null||ma50v===null?"Histórico insuficiente para SMA 20/50":(ma20v>ma50v?"SMA 20 por encima de SMA 50 (sesgo alcista)":ma20v<ma50v?"SMA 20 por debajo de SMA 50 (sesgo bajista)":"SMA 20 y SMA 50 prácticamente iguales");
 const overlap=x.ob_zone&&x.ote_zone?Math.max(0,Math.min(Math.max(...x.ob_zone),Math.max(...x.ote_zone))-Math.max(Math.min(...x.ob_zone),Math.min(...x.ote_zone))):0;
 const reason=(String(x.pattern||"").toLowerCase().includes("ruptura")?"Ruptura de OB menor y retesteo de la zona OB/OTE con rechazo. ":"Confluencia de zona de Order Block y retroceso OTE con rechazo. ")+(isLong?"Sesgo esperado LONG: continuación alcista tras defender la zona. ":"Sesgo esperado SHORT: continuación bajista tras rechazar la zona. ")+maRead+". El stop se sitúa fuera del extremo que invalida la estructura menor; el analista determina si corresponde por debajo o por encima según la dirección y el contexto del mercado, sin colocar una distancia fija ni asumir el mismo lado para LONG y SHORT. "+(overlap>0?"OB y OTE presentan solapamiento, reforzando la confluencia.":"La zona OB/OTE no muestra solapamiento medible.");
 const stats=window.getTradingSignalStats?window.getTradingSignalStats(x.pattern,x.timeframe,String(x.side||"").toLowerCase(),x.symbol):{sample_size:0,win_rate:null,min_sample:30};
 const probability=Number.isFinite(Number(x._rankWinRate))?(Number(x._rankWinRate).toFixed(1)+"% · n="+x._rankSample+" · "+(x._rankSource==="live"?"resultados reales Top 20":"backtest OHLC por instrumento")):(stats.win_rate===null?"Sin muestra suficiente · n="+stats.sample_size+"/"+(stats.min_sample||30):stats.win_rate.toFixed(1)+"% · n="+stats.sample_size);
 $("ideaNumbers").innerHTML=[
 ["Precio de referencia",fmt(x.price)],["Entrada de referencia",fmt(x.entry_reference)],["Zona de entrada",fmt(x.entry_zone[0])+" – "+fmt(x.entry_zone[1])],["Order Block (OB)",x.ob_zone?fmt(x.ob_zone[0])+" – "+fmt(x.ob_zone[1]):"No disponible"],["OTE 0,62–0,705",x.ote_zone?fmt(x.ote_zone[0])+" – "+fmt(x.ote_zone[1]):"No disponible"],["SMA 20 / SMA 50",ma20v===null||ma50v===null?"Histórico insuficiente":fmt(ma20v)+" / "+fmt(ma50v)],["Referencia estructura menor",x.structure_reference!==undefined?fmt(x.structure_reference):"No disponible"],["Stop Loss · invalidación estructura menor",fmt(x.invalidation)+(x.stop_basis?" · "+x.stop_basis:"")],["Stop Loss · riesgo porcentual",pct(tradeMetrics(x).risk)+" respecto a entrada"],["Take Profits · beneficio porcentual",tradeMetrics(x).targets.map(t=>t.label+" · "+pct(t.reward)+" · R:R 1:"+(t.rr===null?"—":t.rr.toFixed(2))).join(" / ")||"—"],["Take Profits",tradeMetrics(x).targets.map(t=>t.label+" · "+fmt(t.value)).join(" / ")||"—"],["Compuerta multi temporal",x.mtf_gate?.passed===true?("APROBADA · 4H "+x.mtf_gate.context_4h+" · 1H "+x.mtf_gate.context_1h+" · "+x.mtf_gate.confirmation_15m+" · ejecución "+x.timeframe):"No aprobada / sin datos"],["Probabilidad histórica de éxito",probability]
 ].map(([k,v])=>'<div class="card"><small class="muted">'+safe(k)+'</small><strong>'+safe(v)+'</strong></div>').join("");
 $("ideaPattern").textContent=reason+" Probabilidad estimada: "+probability+". Se basa primero en resultados reales cerrados del Top 20 cuando hay muestra suficiente; en caso contrario, en un backtest OHLC agregado de Phemex por patrón, temporalidad de ejecución y dirección, con entrada en zona y horizonte máximo de 100 velas y regla conservadora de Stop Loss primero si TP y SL aparecen en la misma vela. No incorpora comisiones, spread ni deslizamiento. Requiere al menos 30 muestras y no es una garantía.";
 const resolved=["won","lost"].includes(x.dbStatus);
 $("ideaTrackingAction").innerHTML=x.dbId?(resolved?'<strong>Operación completada · '+(x.dbStatus==="won"?"TAKE PROFIT":"STOP LOSS")+'</strong><p class="small muted">Resultado registrado: '+(x.outcome_r===null||x.outcome_r===undefined?"Sin R cuantificado":safe(x.outcome_r)+"R")+' · Se conserva en el historial independiente del Top 20.</p>':(x.top20Active?'<strong>Operación activa en el Top 20 · posición #'+safe(x.top20Rank)+'</strong><p class="small muted">El monitor automático comprobará la entrada, el Take Profit y el Stop Loss. El registro manual solo sirve para corregir un resultado confirmado.</p><button type="button" class="btn secondary" id="recordIdeaOutcome">Registrar resultado confirmado</button>':'<strong>Fuera del Top 20 activo</strong><p class="small muted">Esta idea no ocupa una de las 20 posiciones. Si es desplazada, no se guarda como operación completada ni entra en el historial.</p>')):'<p class="small muted">Inicia sesión para consultar el seguimiento privado.</p>';
 const recordButton=$("recordIdeaOutcome");if(recordButton)recordButton.onclick=()=>window.recordScannerOutcome?.(x.dbId);
 $("ideaSource").textContent="Fuente: "+(x.source||"No indicada")+" · Estado: "+(x.dbStatus||x.status||"ACTIVATED")+" · Activación: "+new Date(x.activated_at).toLocaleString("es-ES");
 $("ideaChartWrap").querySelector(".idea-chart-hit").onclick=()=>openLargeImage(x,svg);
 detail.scrollIntoView({behavior:"smooth",block:"start"});
}
function openLargeImage(x,svg){
 $("chartModalTitle").textContent=x.symbol+" · "+x.timeframe+" · Imagen de la idea";
 $("ideaImageLarge").innerHTML=svg;modal.classList.add("open");
}
$("ideaBack").onclick=()=>{detail.classList.add("hidden");$("scanList").classList.remove("hidden");tfGroups.classList.remove("hidden");panel.scrollIntoView({behavior:"smooth",block:"start"});};
$("chartModalClose").onclick=()=>{modal.classList.remove("open");$("ideaImageLarge").innerHTML="";};
modal.addEventListener("click",e=>{if(e.target===modal){modal.classList.remove("open");$("ideaImageLarge").innerHTML="";}});

function renderTop20History(rows){
 const el=$("top20HistoryList");if(!el)return;
 const items=Array.isArray(rows)?rows:[];
 el.innerHTML=items.length?items.map(h=>'<article class="item"><div class="item-head"><strong>'+safe(h.symbol)+' · '+safe(String(h.side||"").toUpperCase())+'</strong><span class="tag '+(h.outcome==="won"?"good":"bad")+'">'+(h.outcome==="won"?"TAKE PROFIT":"STOP LOSS")+'</span></div><p>Posición al entrar: #'+safe(h.rank_position)+' · Probabilidad: '+safe(Number(h.rank_probability).toFixed(1))+'% · n='+safe(h.rank_sample_size)+' · Fuente: '+(h.rank_source==='live'?'resultados reales Top 20':'backtest OHLC agrupado')+' · R:R: 1:'+safe(Number(h.rank_rr).toFixed(2))+'</p><p>Resultado: '+safe(Number(h.outcome_r).toFixed(2))+'R · '+safe(h.timeframe)+' · '+safe(h.pattern||"")+'</p><small class="muted">'+new Date(h.resolved_at).toLocaleString("es-ES")+'</small></article>').join(""):'<div class="empty">Todavía no hay operaciones del Top 20 que hayan completado TP o SL. Las ideas desplazadas no se guardan en este historial.</div>';
}
window.tradingTop20History=window.tradingTop20History||[];
renderTop20History(window.tradingTop20History);
window.addEventListener("trading-top20-history-updated",e=>{window.tradingTop20History=e.detail?.items||[];renderTop20History(window.tradingTop20History);});

function render(){
 if(!data)return;
 renderTimeframeGroups();
 const globalTop20=rankBestIdeas(data.opportunities||[]);
 window.dispatchEvent(new CustomEvent("trading-top20-membership",{detail:{items:globalTop20.map((x,i)=>({signal_id:x.id,rank:i+1,probability:x._rankWinRate,rr:x._rankRR,source:x._rankSource,sample:x._rankSample}))}}));
 const tf=window.marketSelectedTimeframe||"all";
 const candidates=(data.opportunities||[]).filter(x=>tf==="all"||x.timeframe===tf);currentRows=rankBestIdeas(candidates);
 $("scanStats").innerHTML='<div class="card"><strong>'+data.symbols_scanned+'</strong><small>Activos revisados</small></div><div class="card"><strong>'+data.frames_scanned+'</strong><small>Marcos revisados</small></div><div class="card"><strong>'+currentRows.length+'</strong><small>Ideas clasificadas · máximo 20</small></div>';
 const scanAge=Date.now()-new Date(data.updated_at).getTime();const progress=data.scan_progress||{};const coverage=progress.last_cycle&&progress.completed_count===0?progress.last_cycle:progress;const completed=Number(coverage.completed_count||0),total=Number(coverage.total_symbols||data.universe_symbols||0),coveragePct=Number(coverage.coverage_pct||0);$("scanStatus").className=scanAge>600000?"notice danger":"notice";$("scanStatus").textContent="Ranking: "+currentRows.length+"/20 ideas válidas de "+candidates.length+" candidatas · mínimo 30 resultados cerrados por estrategia · probabilidades calculadas con backtest histórico que aplica la misma compuerta multi temporal. Universo Phemex: "+completed+"/"+total+" contratos completos ("+coveragePct+"%) · cursor "+data.scan_cursor+" · lote "+data.phemex_symbols_scanned+" · 7 marcos. Orden: mayor probabilidad histórica; desempate por mayor R:R realizado y, si persiste el empate, activación más reciente. Último escaneo: "+new Date(data.updated_at).toLocaleString("es-ES")+" · hace "+Math.max(0,Math.floor(scanAge/60000))+" min · "+(data.errors?.length||0)+" errores de lectura.";
 if(!currentRows.length){
  $("scanList").innerHTML='<div class="notice">Todavía no hay 20 ideas que cumplan los criterios: mínimo 30 muestras de backtest OHLC o resultados reales del Top 20 para estimar la probabilidad histórica agregada por estrategia, temporalidad de ejecución y dirección. Las candidatas sin muestra suficiente no se presentan como parte del Top 20.</div><div class="empty">No hay ideas validadas disponibles para el Top 20 en este momento. El ranking se actualizará cuando existan resultados verificables.</div>';
  detail.classList.add("hidden");$("scanList").classList.remove("hidden");return;
 }
 $("scanList").innerHTML=currentRows.map((x,i)=>{const perf=(x._rankSource==="live"?"Acierto real Top 20 ":"Backtest OHLC por instrumento ")+x._rankWinRate.toFixed(1)+"% · R:R 1:"+x._rankRR.toFixed(2)+" · expectativa "+(x._rankExpectancy>=0?"+":"")+x._rankExpectancy.toFixed(2)+"R/operación · n="+x._rankSample,metrics=tradeMetrics(x),targetSummary=metrics.targets.map(t=>t.label+': '+fmt(t.value)+' · movimiento '+pct(t.reward)+' · R:R 1:'+(t.rr===null?'—':t.rr.toFixed(2))).join(' | ');return '<article class="item idea-card" role="button" tabindex="0" data-idea="'+i+'"><div class="item-head"><div><strong>'+safe(x.symbol)+' · '+safe(x.side)+'</strong><div class="small muted">'+safe(x.timeframe)+' · '+safe(x.pattern)+'</div></div><span class="tag">'+new Date(x.activated_at).toLocaleTimeString("es-ES")+'</span></div><p>Entrada: '+fmt(x.entry_zone[0])+' – '+fmt(x.entry_zone[1])+' · Stop Loss: '+fmt(x.invalidation)+' · distancia entrada→SL: '+pct(metrics.risk)+'</p><p>Take Profits: '+safe(targetSummary||'Sin objetivos registrados')+'</p><div class="small muted">'+new Date(x.activated_at).toLocaleString("es-ES")+' · '+safe(x.source)+'</div><div class="small muted">'+safe(perf)+'</div><div class="small good" style="margin-top:7px">Abrir ficha y gráfico específico de esta operativa →</div></article>';}).join("");
}
$("scanList").addEventListener("click",e=>{const card=e.target.closest("[data-idea]");if(card)showIdea(currentRows[Number(card.dataset.idea)]);});
$("scanList").addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){const card=e.target.closest("[data-idea]");if(card){e.preventDefault();showIdea(currentRows[Number(card.dataset.idea)]);}}});
function mergeStoredSignals(){if(!data)return;const records=window.tradingScannerRecordsById||{};data.opportunities=(data.opportunities||[]).map(x=>{const r=records[x.id];return r?{...x,dbId:r.id,dbStatus:r.status,outcome_r:r.outcome_r,top20Active:r.top20_active===true,top20Rank:r.top20_rank??null,top20Source:r.top20_source??null,top20SampleSize:r.top20_sample_size??null}:x;});}window.addEventListener("trading-signal-records-updated",()=>{mergeStoredSignals();render();});
async function load(){try{const r=await fetch("./data/opportunities.json?ts="+Date.now(),{cache:"no-store"});if(!r.ok)throw new Error("HTTP "+r.status);data=await r.json();mergeStoredSignals();render();}catch(e){$("scanStatus").className="notice danger";$("scanStatus").textContent="No se ha podido cargar el escáner: "+e.message+". El análisis automático aún no ha publicado datos.";}}
window.addEventListener("market-timeframe-change",()=>{detail.classList.add("hidden");$("scanList").classList.remove("hidden");render();});
load();setInterval(load,60000);
})();
(function(){
'use strict';
const $=id=>document.getElementById(id);
const state={projects:[],projectId:'',plan:null,events:[],synced:false};
const departments=[
 ['DG','Dirección General','Coordinación y estrategia',1],
 ['ED','Editorial y KDP','Catálogo, edición y publicación',2],
 ['IN','Investigación','Fuentes, análisis y documentación',2],
 ['CR','Creatividad y guion','Concepto, narrativa y guiones',2],
 ['DI','Diseño e ilustración','Identidad, arte y maquetación',2],
 ['PR','Producción','Planificación y control de calidad',2],
 ['MK','Marketing','Contenido, audiencia y campañas',2],
 ['DI','Distribución','Canales, metadatos y lanzamiento',2],
 ['FA','Finanzas y administración','Presupuestos y operaciones',2],
 ['AT','Automatización y tecnología','Sistemas, datos e infraestructura',1]
];
function renderDepartments(){
 $('departments').innerHTML=departments.map(d=>'<article class="dept"><span class="dept-icon">'+d[0]+'</span><div><strong>'+esc(d[1])+'</strong><small>'+d[3]+' PERFILES · POR CONFIGURAR</small></div></article>').join('');
}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function notice(msg,error){const n=$('notice');n.textContent=msg||'';n.classList.toggle('error',!!error);}
async function api(url,opts){
 const r=await fetch(url,Object.assign({credentials:'same-origin',headers:{'Accept':'application/json'}},opts||{}));
 let d={};try{d=await r.json()}catch(e){}
 if(!r.ok||d.ok===false)throw new Error(d.message||d.error||('HTTP '+r.status));
 return d;
}
function statusLabel(task){
 const s=task.approval_status==='approved'?'approved':task.approval_status==='rejected'?'cancelled':task.status||'queued';
 const names={queued:'EN COLA',in_progress:'EN CURSO',review:'REVISIÓN',blocked:'BLOQUEADA',completed:'COMPLETADA',cancelled:'CANCELADA',awaiting_approval:'ESPERA APROBACIÓN',approved:'APROBADA'};
 return '<span class="status '+esc(s)+'">'+(names[s]||esc(s).toUpperCase())+'</span>';
}
async function loadProjects(){
 notice('Actualizando proyectos…');
 const d=await api('/api/projects');
 state.projects=d.projects||[];
 $('metric-projects').textContent=state.projects.length;
 const sel=$('project-select'), previous=state.projectId;
 sel.innerHTML=state.projects.length?state.projects.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.title||p.id)+'</option>').join(''):'<option value="">No hay proyectos todavía</option>';
 if(state.projects.length){
  state.projectId=state.projects.some(p=>p.id===previous)?previous:state.projects[0].id;
  sel.value=state.projectId;$('sync').disabled=false;
  await loadPlan();
 }else{
  state.projectId='';state.plan=null;$('sync').disabled=true;
  $('project-summary').textContent='Crea un proyecto desde la oficina para empezar a coordinarlo aquí.';
  $('task-area').innerHTML='<div class="empty">Aún no hay proyectos registrados.</div>';
  $('events').innerHTML='<div class="empty">No hay historial disponible.</div>';
  $('metric-tasks').textContent='0';$('metric-ready').textContent='0';$('metric-approvals').textContent='0';
 }
 notice('');
}
async function loadPlan(){
 if(!state.projectId)return;
 const d=await api('/api/director/projects/'+encodeURIComponent(state.projectId)+'/plan');
 state.plan=d.plan||null;
 state.synced=!!(state.plan&&state.plan.persisted);
 renderPlan();
 if(state.synced)await loadEvents();else $('events').innerHTML='<div class="empty">Sincroniza este proyecto para empezar a guardar decisiones e historial del Director.</div>';
}
function renderPlan(){
 const p=state.plan;if(!p)return;
 const tasks=p.tasks||[],ready=p.ready_task_ids||[];
 const pending=tasks.filter(t=>t.approval_required&&t.approval_status!=='approved'&&t.approval_status!=='rejected').length;
 $('metric-tasks').textContent=tasks.length;$('metric-ready').textContent=ready.length;$('metric-approvals').textContent=pending;
 $('project-summary').textContent=(p.objective||'Plan de trabajo')+' · '+(state.synced?'Plan persistido · revisión '+(p.revision||1):'Vista previa · pendiente de sincronización');
 $('task-area').innerHTML=tasks.length?tasks.map(t=>{
  const approval=t.approval_required&&t.approval_status!=='approved'&&t.approval_status!=='rejected';
  const actions=state.synced&&approval?'<div class="task-actions"><button class="mini ok" data-decision="approved" data-task="'+esc(t.id)+'">✓ Aprobar</button><button class="mini no" data-decision="rejected" data-task="'+esc(t.id)+'">✕ Rechazar</button></div>':'';
  return '<article class="task"><div><div class="task-title">'+esc(t.title||t.id)+'</div><div class="task-meta"><span>'+esc(t.assignee||'Sin asignar')+'</span><span>ID: '+esc(t.id)+'</span>'+(t.action_type?'<span>'+esc(t.action_type)+'</span>':'')+'</div></div><div class="task-actions">'+statusLabel(t)+actions+'</div></article>';
 }).join(''):'<div class="empty">El proyecto todavía no contiene tareas.</div>';
}
async function syncPlan(){
 if(!state.projectId)return;
 $('sync').disabled=true;notice('Sincronizando plan y conservando decisiones previas…');
 try{await api('/api/director/projects/'+encodeURIComponent(state.projectId)+'/plan',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});await loadPlan();notice('Proyecto sincronizado. Las decisiones quedan registradas en el Director.');}
 catch(e){notice('No se pudo sincronizar: '+e.message,true);}
 finally{$('sync').disabled=false;}
}
async function decide(taskId,decision){
 const label=decision==='approved'?'aprobar':'rechazar';
 if(!window.confirm('¿Confirmas '+label+' esta acción para esta tarea? Esta decisión quedará registrada.'))return;
 try{
  const note=window.prompt('Nota para el historial (opcional):','')||'';
  await api('/api/director/projects/'+encodeURIComponent(state.projectId)+'/tasks/'+encodeURIComponent(taskId)+'/approval',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision,note})});
  await loadPlan();notice('Decisión guardada en el historial del Director.');
 }catch(e){notice('No se pudo guardar la decisión: '+e.message,true);}
}
async function loadEvents(){
 try{
  const d=await api('/api/director/projects/'+encodeURIComponent(state.projectId)+'/events');
  state.events=d.events||[];
  $('events').innerHTML=state.events.length?state.events.map(e=>'<article class="event"><time>'+esc((e.created_at||'').replace('T',' ').slice(0,16))+'</time><div><strong>'+esc((e.event_type||'event').replaceAll('_',' ').toUpperCase())+'</strong><p>'+esc(e.task_id||'Proyecto')+' · '+esc(e.actor||'sistema')+(e.detail&&e.detail.note?' · '+esc(e.detail.note):'')+'</p></div></article>').join(''):'<div class="empty">Todavía no hay eventos registrados.</div>';
 }catch(e){$('events').innerHTML='<div class="empty">Historial no disponible: '+esc(e.message)+'</div>';}
}
$('refresh').addEventListener('click',()=>loadProjects().catch(e=>notice('No se pudieron cargar los proyectos: '+e.message,true)));
$('project-select').addEventListener('change',async e=>{state.projectId=e.target.value;try{await loadPlan();}catch(err){notice(err.message,true);}});
$('sync').addEventListener('click',syncPlan);
$('task-area').addEventListener('click',e=>{const b=e.target.closest('[data-decision]');if(b)decide(b.dataset.task,b.dataset.decision);});
renderDepartments();
loadProjects().catch(e=>{notice('No se pudo conectar con el backend: '+e.message,true);$('project-summary').textContent='Comprueba que has iniciado sesión en My Virtual Office.';});
})();
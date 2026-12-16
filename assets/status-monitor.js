(() => {
 'use strict';
 function summarize(items){
  const count=(state)=>items.filter(value=>value===state).length;
  const down=count('down'), degraded=count('degraded'), unknown=count('unknown'), restricted=count('restricted'), up=count('up');
  if (down) return ['down',down===1?'Interrupción confirmada en 1 componente':'Interrupción confirmada en '+down+' componentes'];
  if (degraded) return ['degraded',degraded===1?'1 componente en comprobación':degraded+' componentes en comprobación'];
  if (!items.length||unknown) return ['unknown',unknown===items.length?'Estado actual sin confirmar':'Hay componentes sin datos recientes'];
  if (restricted) return ['restricted',up+' componentes operativos · '+restricted+' con acceso restringido'];
  return ['up','Todos los componentes monitorizados están operativos'];
 }
 if(typeof document==='undefined'){
  if(typeof module!=='undefined')module.exports={summarize};
  return;
 }
 document.documentElement.lang = 'es';
 const stamps = new Intl.DateTimeFormat('es-ES', {dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'});
 const groups = [
  ['Bislamic',['store','blog']],
  ['islamic.app',['app','api','cdn']],
  ['deen.social',['mastodon-web','mastodon-media','mastodon-stream']]
 ];
 const names = {store:'Tienda',blog:'Blog',app:'Web',api:'API',cdn:'CDN','mastodon-web':'Web y API','mastodon-media':'Archivos','mastodon-stream':'Streaming'};
 const labels = {up:'Operativo',restricted:'Acceso restringido',degraded:'En comprobación',down:'Interrupción',unknown:'Sin datos recientes'};
 let panel, timer, busy=false, latest=null;
 const el=(tag,text,klass)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(klass)n.className=klass;return n};
 const link=(text,url)=>{const a=el('a',text);a.href=url;return a;};
 function applyText(node,text){if(node.textContent!==text)node.textContent=text;}
 function addHistoryAnchor(main){
  const heading=[...main.querySelectorAll('h2')].find(x=>x.textContent.trim()==='Historial de disponibilidad');
  if(heading)heading.id='historial';
 }
 function render(){
  if(!panel?.isConnected)return;
  const age=latest&&Date.now()-latest.checkedAt;
  const fresh=latest?.fresh===true&&Number.isFinite(age)&&age>=0&&age<=900000;
  const services=new Map((fresh?latest.services:[]).map(v=>[v.id,v]));
  const meta=panel.querySelector('.status-monitor-meta');
  const view= fresh ? 'Última comprobación: '+stamps.format(latest.checkedAt)+' (Madrid)' : 'Sin mediciones recientes. No se puede confirmar el estado actual.';
  applyText(meta,view);
  const statuses=groups.flatMap(([,ids])=>ids.map(id=>{
   const s=services.get(id)?.status;
   return Object.hasOwn(labels,s)?s:'unknown';
  }));
  const store=latest?.services?.find(v=>v.id==='store');
  const limited=fresh&&store?.limited===true&&store.status==='unknown';
  const last=store?.lastValid;
  const lastKnown=['up','down'].includes(last?.status)&&Number.isFinite(last?.checkedAt)&&last.checkedAt>0&&last.checkedAt<=Date.now();
  const [tone,line]=summarize(statuses);
  const headline=tone==='unknown'&&limited&&statuses.filter(x=>x==='unknown').length===1
   ?'No se ha podido comprobar el estado de la tienda':line;
  const summary=panel.querySelector('.status-monitor-summary');
  if(summary.dataset.tone!==tone)summary.dataset.tone=tone;
  applyText(summary,headline);
  const key=JSON.stringify([statuses,limited,lastKnown?last:null]);
  if(panel.dataset.statusKey===key)return;
  panel.dataset.statusKey=key;
  const output=panel.querySelector('.status-monitor-groups');
  const fragment=document.createDocumentFragment();
  for(const [name,ids] of groups){
   const group=el('section',null,'status-monitor-group');
   group.append(el('h3',name)); const list=el('ul');
   for(const id of ids){
    const row=el('li');const status=services.get(id)?.status;
    const known=Object.hasOwn(labels,status)?status:'unknown';
    row.append(el('span',names[id]),el('span',id==='store'&&limited?'Comprobación limitada':labels[known],'status-monitor-tag status-monitor-'+known));
    if(id==='store'&&known==='unknown'&&lastKnown) row.append(el('span','Último resultado válido: '+labels[last.status]+' · '+stamps.format(last.checkedAt)+' (Madrid)','status-monitor-last-valid'));
    list.append(row);
   }
   group.append(list); fragment.append(group);
  }
  output.replaceChildren(fragment);
 }
 async function refresh(){
  if(busy||!panel?.isConnected||document.hidden)return;
  busy=true;
  try{
   const r=await fetch('https://bislamic-status-monitor.bislamic.workers.dev/v1/status',{cache:'no-store',signal:AbortSignal.timeout(6000)});
   if(!r.ok)throw Error('unavailable');
   const d=await r.json();if(!Array.isArray(d.services))throw Error('invalid');
   latest=d;
  }catch{latest=null;}
  finally{busy=false;render();}
 }
 function ensure(){
  if(location.pathname!=='/'){clearInterval(timer);timer=null;return;}
  const main=document.querySelector('main'), intro=main?.querySelector('h1');
  if(!intro)return;
  addHistoryAnchor(main);
  if(panel?.isConnected)return;
  panel=el('section',null,'status-monitor');panel.setAttribute('aria-labelledby','status-monitor-heading');
  const title=el('h2','Última comprobación de los servicios');title.id='status-monitor-heading';
  const top=el('div',null,'status-monitor-top');
  const summary=el('p',null,'status-monitor-summary');summary.setAttribute('role','status');summary.setAttribute('aria-atomic','true');
  const meta=el('p',null,'status-monitor-meta');
  top.append(title,summary,meta);
  const actions=el('nav',null,'status-monitor-actions');actions.setAttribute('aria-label','Ayuda e incidencias');
  actions.append(link('Ver historial','#historial'),link('Ver o seguir incidencias','https://github.com/Bislamic/upptime/issues?q=is%3Aissue+label%3Astatus'),link('Contactar con soporte','https://www.bislamic.com/pages/contact'));
  const details=el('details',null,'status-monitor-details');
  details.append(el('summary','Qué comprobamos y cómo leer los estados'));
  const legend=el('dl');
  for(const [name,meaning] of [
   ['Operativo','El servicio respondió a la comprobación que le corresponde.'],
   ['En comprobación','Una medición falló; el monitor espera otra antes de confirmar una interrupción.'],
   ['Interrupción','Fallaron al menos dos comprobaciones consecutivas.'],
   ['Acceso restringido','El servicio responde, pero pide autorización para entrar.'],
   ['Comprobación limitada','La tienda limitó el acceso del monitor. Esto no confirma si está operativa o caída.'],
   ['Sin datos recientes','No hay una comprobación válida de los últimos 15 minutos.']
  ])legend.append(el('dt',name),el('dd',meaning));
  details.append(legend,el('p','Las colas de Mastodon, la entrega de notificaciones y el checkout no se comprueban desde esta página.'));
  panel.append(top,el('div',null,'status-monitor-groups'),actions,details);
  const anchor=intro.nextElementSibling?.tagName==='P'?intro.nextElementSibling:intro;
  anchor.after(panel);render();refresh();
  if(!timer)timer=setInterval(()=>{render();refresh();},60000);
 }
 function start(){
  ensure();
  const root=document.querySelector('#sapper')||document.body;
  let queued=false;
  new MutationObserver(()=>{if(queued)return;queued=true;queueMicrotask(()=>{queued=false;ensure()});}).observe(root,{childList:true,subtree:true});
  document.addEventListener('visibilitychange',()=>{render();refresh();});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();

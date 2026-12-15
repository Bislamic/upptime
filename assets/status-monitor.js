(() => {
 'use strict';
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
 function render(){
  if(!panel?.isConnected)return;
  const age=latest&&Date.now()-latest.checkedAt;
  const fresh=latest?.fresh===true&&Number.isFinite(age)&&age>=0&&age<=900000;
  const services=new Map((fresh?latest.services:[]).map(v=>[v.id,v]));
  const meta=panel.querySelector('.status-monitor-meta');
  const view= fresh ? 'Última comprobación: '+stamps.format(latest.checkedAt)+' (Madrid)' : 'Sin mediciones recientes. No se puede confirmar el estado actual.';
  if(meta.textContent!==view)meta.textContent=view;
  const output=panel.querySelector('.status-monitor-groups');
  const fragment=document.createDocumentFragment();
  for(const [name,ids] of groups){
   const group=el('section',null,'status-monitor-group');
   group.append(el('h3',name)); const list=el('ul');
   for(const id of ids){
    const row=el('li');const status=services.get(id)?.status;
    const known=Object.hasOwn(labels,status)?status:'unknown';
    row.append(el('span',names[id]),el('span',labels[known],'status-monitor-tag status-monitor-'+known));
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
  if(panel?.isConnected)return;
  const main=document.querySelector('main'), intro=main?.querySelector('h1');
  if(!intro)return;
  panel=el('section',null,'status-monitor');panel.setAttribute('aria-labelledby','status-monitor-heading');
  const title=el('h2','Última comprobación de los servicios');title.id='status-monitor-heading';
  const meta=el('p',null,'status-monitor-meta');meta.setAttribute('role','status');
  panel.append(title,meta,el('div',null,'status-monitor-groups'),el('p','Las colas de Mastodon, la entrega de notificaciones y el checkout no se comprueban desde esta página.','status-monitor-note'));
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

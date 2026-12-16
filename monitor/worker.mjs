const SITE = 'https://status.bislamic.com';
const MAX_AGE = 15 * 60 * 1000;
const KEY = 'snapshot-v1';
const STORE_URL = 'https://www.bislamic.com/';
const endpoints = [
 ['store','Bislamic · tienda',STORE_URL,'store'],
 ['blog','Bislamic Deen · blog','https://deen.bislamic.com/','ghost'],
 ['app','islamic.app · web','https://islamic.app/','app'],
 ['api','islamic.app · API','https://api.islamic.app/health','app-api'],
 ['cdn','islamic.app · CDN','https://cdn.islamic.app/health','app-cdn'],
 ['mastodon-web','deen.social · web y API','https://deen.social/health','mastodon'],
 ['mastodon-media','deen.social · archivos','https://files.deen.social/media-healthcheck.png','png'],
 ['mastodon-stream','deen.social · streaming','https://streaming.deen.social/api/v1/streaming/health','ok'],
];
const pngSignature = [137,80,78,71,13,10,26,10];

export function storeRetryAt(value, now=Date.now()) {
 const raw=value?.trim()??'';
 const requested=/^\d+$/.test(raw)?now+Number(raw)*1000:Date.parse(raw);
 return Number.isFinite(requested)?Math.max(now+10*60*1000,requested):now+10*60*1000;
}

export function inspectScheduled(endpoint, previous, now, request=fetch, env={}) {
 const last=endpoint[0]==='store'?previous?.services?.find(x=>x.id==='store'):null;
 if(last?.httpCode===429 && Number.isFinite(last.retryAt) && now<last.retryAt) {
  return {id:endpoint[0],name:endpoint[1],status:'unknown',reason:'probe-access',httpCode:429,ms:null,retryAt:last.retryAt};
 }
 return inspect(endpoint,request,env);
}

async function readPrefix(response, limit) {
 const reader = response.body?.getReader();
 if (!reader) return new Uint8Array();
 const bytes = new Uint8Array(limit);
 let offset = 0;
 try {
  while (offset < limit) {
   const {done,value} = await reader.read();
   if (done) break;
   const chunk = value.subarray(0,limit-offset);
   bytes.set(chunk,offset); offset += chunk.byteLength;
  }
 } finally { await reader.cancel().catch(()=>{}); }
 return bytes.subarray(0,offset);
}

export async function inspect([id,name,url,kind], request=fetch, env={}) {
 const start=Date.now();
 const result=(status,reason,httpCode)=>({id,name,status,reason,httpCode,ms:Date.now()-start});
 const blocked=(r)=>[401,403,429].includes(r.status)||r.headers.get('cf-mitigated')==='challenge';
 try {
  // Follow only the expected Ghost interstitial; all other redirects are failures.
  const options={redirect:'manual',signal:AbortSignal.timeout(7000),headers:{'Cache-Control':'no-cache','Accept':'*/*','User-Agent':'BislamicStatusMonitor/1.1 (+https://status.bislamic.com/)'}};
  // This domain-scoped credential is optional; never send it to any other
  // endpoint or to a redirect target. Secret values never enter KV or logs.
  if(id==='store' && kind==='store' && url===STORE_URL) {
   const sig=[env.SHOPIFY_SIGNATURE,env.SHOPIFY_SIGNATURE_INPUT,env.SHOPIFY_SIGNATURE_AGENT];
   if(sig.every(v=>typeof v==='string' && v.trim() && !/[\r\n]/.test(v))) {
    [options.headers.Signature,options.headers['Signature-Input'],options.headers['Signature-Agent']]=sig;
   }
  }
  let r=await request(url,options);
  let privateGate=false;
  if (kind==='ghost' && r.status>=300 && r.status<400) {
   const location=r.headers.get('location');
   if (!location) return result('down','redirect');
   const dest=new URL(location,url);
   if (dest.origin!==new URL(url).origin || dest.pathname!=='/private/') return result('down','redirect');
   await r.body?.cancel();
   r=await request(dest.href,options); privateGate=true;
  }
  if (blocked(r)) {
   const limited=result('unknown','probe-access',r.status);
   if(id==='store' && kind==='store' && r.status===429) limited.retryAt=storeRetryAt(r.headers.get('retry-after'));
   await r.body?.cancel();
   return limited;
  }
  if (r.status!==200) { await r.body?.cancel(); return result('down','http',r.status); }
  const type=r.headers.get('content-type')?.split(';')[0].trim();
  const bytes=await readPrefix(r,kind==='png'?8:kind==='ok'||kind==='mastodon'?32:kind.endsWith('-api')||kind.endsWith('-cdn')?8192:131072);
  if (kind==='png') return type==='image/png'&&pngSignature.every((v,i)=>bytes[i]===v)?result('up',null):result('down','content');
  const body=new TextDecoder().decode(bytes);
  if (kind==='ok' || kind==='mastodon') {
   if (type!=='text/plain'||body.trim()!=='OK') return result('down','content');
   if(kind==='mastodon') {
    const api=await request('https://deen.social/api/v2/instance',options);
    if(blocked(api)) { await api.body?.cancel(); return result('unknown','probe-access',api.status); }
    if(api.status!==200 || !api.headers.get('content-type')?.startsWith('application/json')) {
     await api.body?.cancel(); return result('down','instance',api.status);
    }
    const instance=JSON.parse(new TextDecoder().decode(await readPrefix(api,131072)));
    if(instance.domain!=='deen.social'||typeof instance.version!=='string') return result('down','instance');
   }
   return result('up',null);
  }
  if (kind==='app-api'||kind==='app-cdn'){
   if(type!=='application/json') return result('down','content');
   const j=JSON.parse(body);
   const services=j?.data?.services;
   const ok=kind==='app-api'
    ? j.code===200 && j.data?.status==='healthy' && ['d1','kv','r2'].every(k=>services?.[k]==='ok')
    : j.code===200 && j.status==='healthy' && j.data?.domain==='cdn.islamic.app';
   return ok?result('up',null):result('down','dependency');
  }
  if(type!=='text/html') return result('down','content');
  if (kind==='ghost' && privateGate) return /name=["']password["']/i.test(body)?result('restricted',null):result('down','content');
  const match=kind==='store'?/<title[^>]*>\s*Bislamic\b/i:kind==='app'?/<title[^>]*>\s*islamic\.app\b/i:/<title[^>]*>[^<]{0,160}Bislamic Deen/i;
  return match.test(body)?result('up',null):result('down','content');
 } catch { return result('down','unavailable'); }
}

export function combine(current, previous, now=Date.now()) {
 const fresh=previous && Number.isFinite(previous.checkedAt) && now-previous.checkedAt<=MAX_AGE;
 const stored=new Map((previous?.services??[]).map(x=>[x.id,x]));
 const old=fresh?stored:new Map();
 return {checkedAt:now,services:current.map(entry=>{
  const count=entry.status==='down'?(old.get(entry.id)?.failures??0)+1:0;
  const status=count===1?'degraded':entry.status;
  const next={...entry,failures:count,status};
  if(entry.id==='store') {
   const prior=stored.get(entry.id);
   next.lastValid=['up','down'].includes(status)?{status,checkedAt:now}:
    prior?.lastValid??(['up','down'].includes(prior?.status)?{status:prior.status,checkedAt:previous.checkedAt}:null);
  }
  return next;
 })};
}

export function publicSnapshot(snapshot, now=Date.now()) {
 const checkedAt=snapshot?.checkedAt ?? null;
 const fresh=typeof checkedAt==='number' && checkedAt<=now && now-checkedAt<=MAX_AGE;
 const byId=new Map((snapshot?.services??[]).map(x=>[x.id,x]));
 return {checkedAt,fresh,services:endpoints.map(([id,name])=>{
   const saved=byId.get(id);
   const s=fresh?saved:undefined;
   const result={id,name,status:s?.status??'unknown',ms:s?.ms??null};
   if(id==='store') {
    const last=saved?.lastValid;
    result.limited=s?.status==='unknown'&&s.reason==='probe-access';
    result.lastValid=['up','down'].includes(last?.status)&&Number.isFinite(last?.checkedAt)&&last.checkedAt>0&&last.checkedAt<=now
     ? {status:last.status,checkedAt:last.checkedAt}:null;
   }
   return result;
 })};
}

export default {
 async scheduled(controller,env,ctx) {
  ctx.waitUntil((async()=>{
   const old=await env.STATUS.get(KEY,'json');
   const now=Date.now();
   const snapshot=combine(await Promise.all(endpoints.map(e=>inspectScheduled(e,old,now,fetch,env))),old);
   await env.STATUS.put(KEY,JSON.stringify(snapshot));
   console.log(JSON.stringify({msg:'snapshot-written',checkedAt:snapshot.checkedAt,services:snapshot.services.map(({id,status,reason,httpCode})=>({id,status,reason,httpCode}))}));
  })());
 },
 async fetch(request,env) {
  const {pathname}=new URL(request.url);
  if(pathname!=='/v1/status') return new Response('Not found',{status:404});
  if(request.method!=='GET') return new Response('Method not allowed',{status:405,headers:{Allow:'GET'}});
  const headers={'Access-Control-Allow-Origin':SITE,'Cache-Control':'public, max-age=30','X-Content-Type-Options':'nosniff'};
  try {return Response.json(publicSnapshot(await env.STATUS.get(KEY,'json')),{headers});}
  catch {return Response.json(publicSnapshot(null),{status:503,headers:{...headers,'Cache-Control':'no-store'}});}
 }
};

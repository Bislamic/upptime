import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{inspect,combine,publicSnapshot,storeRetryAt,inspectScheduled} from './worker.mjs';
function response(text,contentType='text/plain',status=200,headers={}){
 return new Response(text,{status,headers:{'content-type':contentType,...headers}});
}
const probe=(kind,request)=>inspect(['t','T','https://deen.social/',kind],request);
test('Ghost privado se distingue de servicio caído o público',async()=>{
 const status=await probe('ghost',async url=>url.endsWith('/private/')?
 response('<input name="password">','text/html'):response('', 'text/html',302,{location:'/private/'}));
 assert.equal(status.status,'restricted');
 assert.equal((await probe('ghost',async()=>response('', 'text/html',302,{location:'https://otro.example/private/'}))).status,'down');
 assert.equal((await probe('ghost',async()=>response('<title>Bislamic Deen</title>','text/html'))).status,'up');
});
test('Mastodon web responde OK y la API v2 identifica la instancia',async()=>{
 assert.equal((await probe('mastodon',async u=>u.endsWith('/instance')?response('{"domain":"deen.social","version":"5.0.0"}','application/json'):response('OK'))).status,'up');
 assert.equal((await probe('mastodon',async u=>u.endsWith('/instance')?response('{"domain":"other","version":"5"}','application/json'):response('OK'))).status,'down');
});
test('Streaming no acepta redirects, páginas de error ni OK parcial',async()=>{
 for(const r of [response('OK','text/plain',302),response('OK','text/html'),response('Not OK'),response('OK','text/plain',503)])
  assert.equal((await probe('ok',async()=>r)).status,'down');
 assert.equal((await probe('ok',async()=>response('OK\n'))).status,'up');
});
test('El archivo de prueba debe contener una imagen PNG real',async()=>{
 const good=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
 assert.equal((await probe('png',async()=>response(good,'image/png'))).status,'up');
 assert.equal((await probe('png',async()=>response('not a PNG','image/png'))).status,'down');
});
test('La salud de API exige que estén bien D1, KV y R2, no solo el HTTP 200',async()=>{
 const body=(r2)=>response(JSON.stringify({code:200,data:{status:'healthy',services:{d1:'ok',kv:'ok',r2}}}),'application/json');
 assert.equal((await probe('app-api',async()=>body('ok'))).status,'up');
 assert.equal((await probe('app-api',async()=>body('down'))).status,'down');
 assert.equal((await probe('app-api',async()=>response('{"status":"healthy"}','application/json'))).status,'down');
});
test('CDN exige esquema y dominio esperados',async()=>{
 const body=(domain)=>response(JSON.stringify({code:200,status:'healthy',data:{domain}}),'application/json');
 assert.equal((await probe('app-cdn',async()=>body('cdn.islamic.app'))).status,'up');
 assert.equal((await probe('app-cdn',async()=>body('otro.example'))).status,'down');
});
test('Con una sola muestra mala no se declara caída; un éxito recupera',()=>{
 const bad={id:'store',status:'down'};
 const first=combine([bad],null,1000);
 assert.equal(first.services[0].status,'degraded');
 assert.equal(combine([bad],first,2000).services[0].status,'down');
 assert.equal(combine([bad],first,1000000).services[0].status,'degraded');
 assert.equal(combine([{id:'store',status:'up'}],first,2000).services[0].failures,0);
});
test('Sin muestra reciente, todos los servicios quedan desconocidos',()=>{
 const s={checkedAt:1000,services:[{id:'store',status:'up',ms:200}]};
 assert.equal(publicSnapshot(s,3000).services[0].status,'up');
 for (const [d,n] of [[s,1000000],[null,2000],[s,0]]) {
  assert.equal(publicSnapshot(d,n).fresh,false);
  assert(publicSnapshot(d,n).services.every(x=>x.status==='unknown'));
 }
});
test('Feed público es de solo lectura y no publica detalles internos',async()=>{
 const env={STATUS:{get:async()=>({checkedAt:Date.now(),services:[{id:'store',status:'degraded',ms:30,reason:'hidden',failures:1}]})}};
 const url='https://monitor.example/v1/status';
 const r=await worker.fetch(new Request(url),env);
 assert.equal(r.headers.get('access-control-allow-origin'),'https://status.bislamic.com');
 const item=(await r.json()).services[0];assert.equal(item.status,'degraded');assert(!('reason' in item));
 assert.equal((await worker.fetch(new Request(url,{method:'POST'}),env)).status,405);
});

test('la API v2 puede incluir más de 32 KiB de descripción de instancia',async()=>{
const body=JSON.stringify({domain:'deen.social',version:'5.0.2',description:'x'.repeat(34000)});
assert.equal((await probe('mastodon',async u=>u.endsWith('/instance')?response(body,'application/json'):response('OK'))).status,'up');
});

test('una denegación, un rate limit o un reto no son una confirmación de caída',async()=>{
 for(const code of [401,403,429]){
  const check=await probe('ok',async()=>response('', 'text/plain',code));
  assert.equal(check.status,'unknown');assert.equal(check.httpCode,code);
  assert.equal(combine([check],null,Date.now()).services[0].failures,0);
 }
 assert.equal((await probe('ok',async()=>response('challenge','text/html',503,{'cf-mitigated':'challenge'}))).status,'unknown');
});

test('las tres cabeceras de Shopify solo salen hacia la tienda exacta y sin redirecciones',async()=>{
 const secret={SHOPIFY_SIGNATURE:'fake signature',SHOPIFY_SIGNATURE_INPUT:'fake input',SHOPIFY_SIGNATURE_AGENT:'"https://shopify.com"'};
 const exact='https://www.bislamic.com/';
 const calls=[];
 const request=async (url,options)=>{
  calls.push({url,options});
  return response('', 'text/html',302,{location:'https://other.example/'});
 };
 await inspect(['store','T',exact,'store'],request,secret);
 await inspect(['store','T',exact,'store'],request,{...secret,SHOPIFY_SIGNATURE_INPUT:undefined});
 await inspect(['store','T','https://other.example/','store'],request,secret);
 await inspect(['app','T',exact,'app'],request,secret);
 assert.equal(calls.length,4);
 assert.equal(calls[0].options.redirect,'manual');
 assert.deepEqual(Object.entries(calls[0].options.headers).filter(([k])=>k.startsWith('Signature')),[
  ['Signature','fake signature'],['Signature-Input','fake input'],['Signature-Agent','"https://shopify.com"']]);
 for(const x of calls.slice(1)) assert(!Object.keys(x.options.headers).some(k=>k.startsWith('Signature')));
});

test('la tienda conserva el último resultado válido sin presentarlo como actual',()=>{
 const first=combine([{id:'store',status:'up',ms:20}],null,1000);
 const unknown={id:'store',status:'unknown',reason:'probe-access',httpCode:429};
 const limited=combine([unknown],first,2000);
 const prolonged=combine([unknown],limited,2000000);
 const visible=publicSnapshot(prolonged,2001000).services[0];
 assert.equal(visible.status,'unknown');
 assert.equal(visible.limited,true);
 assert.deepEqual(visible.lastValid,{status:'up',checkedAt:1000});
 assert(!('httpCode' in visible));
 const stale=publicSnapshot(prolonged,4000000).services[0];
 assert.equal(stale.limited,false);
 assert.equal(stale.status,'unknown');
 assert.deepEqual(stale.lastValid,visible.lastValid);
 const other=publicSnapshot(combine([{id:'blog',status:'unknown',reason:'probe-access'}],null,1000),2000).services[1];
 assert(!('limited' in other));
 assert(!('lastValid' in other));
});

test('un 429 de Shopify respeta Retry-After y no dispara otro intento durante la pausa', async()=>{
 const endpoint=['store','T','https://www.bislamic.com/','store'];
 const now=Date.now();
 assert.equal(storeRetryAt(null,now),now+600000);
 assert.equal(storeRetryAt('1200',now),now+1200000);
 assert.equal(storeRetryAt('Wed, 01 Jan 2031 00:00:00 GMT',now),Date.parse('Wed, 01 Jan 2031 00:00:00 GMT'));
 const previous=combine([{id:'store',status:'up',ms:44}],null,now);
 const limited=await inspect(endpoint,async()=>response('', 'text/plain',429,{'retry-after':'1200'}));
 assert(limited.retryAt>=now+1200000);
 const snapshot=combine([limited],previous,now+1);
 const paused=await inspectScheduled(endpoint,snapshot,now+600000,()=>assert.fail('no se consulta durante la pausa'));
 assert.equal(paused.retryAt,limited.retryAt);
 const view=publicSnapshot(combine([paused],snapshot,now+600000),now+600001).services[0];
 assert.equal(view.limited,true);
 assert.equal(view.ms,null);
 assert.deepEqual(view.lastValid,{status:'up',checkedAt:now});
 assert(!('retryAt' in view));
 const recovered=await inspectScheduled(endpoint,snapshot,limited.retryAt,async()=>response('<title>Bislamic</title>','text/html'));
 assert.equal(recovered.status,'up');
 assert(!('retryAt' in recovered));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {summarize}=createRequire(import.meta.url)('../assets/status-monitor.js');
test('un feed vacío, antiguo o parcial nunca muestra verde',()=>{
 assert.equal(summarize([])[0],'unknown');
 assert.equal(summarize(['up','unknown'])[0],'unknown');
 assert.equal(summarize(['unknown','unknown'])[0],'unknown');
});
test('un acceso privado no es una caída ni un todo operativo',()=>{
 assert.deepEqual(summarize(['up','up','restricted']),['restricted','2 componentes operativos · 1 con acceso restringido']);
});
test('la interrupción tiene prioridad sobre los otros estados',()=>{
 assert.equal(summarize(['restricted','up','down','degraded'])[0],'down');
 assert.equal(summarize(['restricted','up','degraded'])[0],'degraded');
 assert.equal(summarize(['up','up'])[0],'up');
});

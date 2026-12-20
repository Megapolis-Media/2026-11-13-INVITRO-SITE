import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
const config = parseEnv(readFileSync('/input/invitrotv.env','utf8'));
const admin = 'Basic '+Buffer.from(config.STUDIO_LOGIN+':'+config.STUDIO_PASSWORD).toString('base64');
const metrics = 'Bearer '+readFileSync('/input/metrics.token','utf8').trim();
const names = ['web','mail','public-read','identity','participation','broadcast','event','media','support'];
for (const [i,name] of names.entries()) {
  const url = 'http://'+name+':'+(i ? 8089+i : 8080);
  const result = await fetch(url+'/metrics',{headers:{authorization:metrics},signal:AbortSignal.timeout(6000)});
  if (!result.ok || !(await result.text()).includes('invitro_ready{service="'+name+'"} 1')) throw Error(name+' unavailable');
}
for (const [path,expected,auth] of [
  ['/',200],['/healthz',204],['/readyz',204],['/api/event',200],['/api/lottery/stats',200],
  ['/api/games',200],['/api/metrika',200],['/api/autodj/v1/inbox?section=orders',401],
  ['/api/admin',401],['/api/admin',200,admin],['/api/studio?section=greetings',200,admin],
  ['/api/studio?section=orders',200,admin],['/api/studio?section=postcards',200,admin],
]) {
  const r = await fetch('http://web:8080'+path,{redirect:'manual',signal:AbortSignal.timeout(10000),
    headers:{'X-Real-IP':'127.0.0.1',...(auth ? {authorization:auth}:{})}});
  await r.body?.cancel();
  if (r.status!==expected) throw Error(path+' HTTP '+r.status);
}
console.log('Ready. All nine targets and read-only HTTP probes passed.');

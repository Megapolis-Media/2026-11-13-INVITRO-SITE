import { runtime } from '../../lib/service-metrics.mjs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isIP } from 'node:net';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createHttpMetrics, metricsContentType } from '../../lib/observability.mjs';
import { env } from './environment.mjs';
import { siteFiles } from './static.mjs';
import { route, routeName } from './routes.mjs';

function value(name) {
  const file = process.env[name + '_FILE'];
  return file ? readFileSync(file,'utf8').trim() : process.env[name];
}
function address(name) {
  const input = value(name);
  const target = URL.parse(input ?? '');
  if (!target || target.origin !== input || !['https:','http:'].includes(target.protocol)) {
    throw new Error('Invalid origin for ' + name);
  }
  return target.origin;
}
const credentials = new Set();
function secret(name) {
  const raw = value(name);
  if (!/^[a-f0-9]{64}$/.test(raw ?? '') || credentials.has(raw)) throw new Error('Invalid or reused ' + name);
  credentials.add(raw);
  return raw;
}
const origin = address('INVITRO_PUBLIC_ORIGIN');
const proxy = process.env.INVITRO_TRUST_INGRESS === '1';
const metrics = createHttpMetrics('web');
const metricsKey = Buffer.from('Bearer ' + secret('INVITRO_METRICS_TOKEN'));
for (const name of ['PARTICIPATION','BROADCAST','EVENT','MEDIA','SUPPORT_SERVICE']) {
  const prefix = 'INVITRO_' + name;
  env[prefix+'_URL'] = address(prefix+'_URL');
  env[prefix+'_TOKEN'] = secret(prefix+'_TOKEN');
}
env.INVITRO_PUBLIC_READ_URL = address('INVITRO_PUBLIC_READ_URL');
if (value('AUTODJ_READ_TOKEN_SHA256')) env.AUTODJ_READ_TOKEN_SHA256 = secret('AUTODJ_READ_TOKEN_SHA256');
const files = await siteFiles(fileURLToPath(new URL('./site/',import.meta.url)));
const health = new Set(['/healthz','/readyz']);
const server = createServer({ headersTimeout:5000, requestTimeout:60000 }, async (req,res) => {
  const started = metrics.start();
  let label = 'unknown';
  const method = req.method;
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  try {
    if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
      res.writeHead(400).end();
      return;
    }
    const url = new URL(req.url,origin);
    const path = url.pathname;
    if (health.has(path) && method === 'GET') {
      label = path;
      res.writeHead(204).end();
      return;
    }
    if (path === '/metrics' && method === 'GET') {
      label = path;
      const supplied = Buffer.from(req.headers.authorization ?? '');
      if (supplied.length !== metricsKey.length || !timingSafeEqual(supplied,metricsKey)) {
        res.writeHead(401).end();
        return;
      }
      res.writeHead(200,{'Content-Type':metricsContentType}).end(metrics.render()+runtime('web',true));
      return;
    }
    const name = routeName(path);
    let response;
    if (name) {
      label = name;
      const headers = new Headers();
      for (const key of ['origin','content-type','authorization','cookie','range']) {
        if (req.headers[key]) headers.set(key,req.headers[key]);
      }
      const ip = proxy ? req.headers['x-real-ip'] : req.socket.remoteAddress;
      if (!ip || !isIP(ip)) { res.writeHead(400).end(); return; }
      headers.set('CF-Connecting-IP',ip);
      const request = new Request(url, {method,headers,
        ...(method === 'POST' && {body:Readable.toWeb(req), duplex:'half'}),
      });
      response = await route(request,name);
    } else {
      response = files(path,method,req.headers);
      if (!response) {
        res.writeHead(404, {Connection:'close'}).end();
        return;
      }
      label = 'static';
    }
    if (!req.complete) res.setHeader('Connection','close');
    for (const [key,val] of response.headers) {
      if (!['set-cookie','connection','transfer-encoding','keep-alive','content-encoding','x-invitro-service-auth'].includes(key)) {
        res.setHeader(key,val);
      }
    }
    const cookies = response.headers.getSetCookie();
    if (cookies.length) res.setHeader('Set-Cookie',cookies);
    res.writeHead(response.status);
    if (response.body) await pipeline(Readable.fromWeb(response.body),res);
    else res.end();
  } catch (error) {
    if (res.headersSent) res.destroy();
    else {
      const known = [400,403,413,415].includes(error?.status);
      res.writeHead(known ? error.status : 503,{'Content-Type':'application/json; charset=utf-8',Connection:'close'});
      res.end(JSON.stringify({error:known ? error.message : 'Сервис временно недоступен. Попробуйте позже.'}));
    }
  } finally {
    metrics.finish(started,label,['GET','HEAD','POST'].includes(method) ? method : 'OTHER',res.statusCode,randomUUID());
  }
});
server.listen(Number(process.env.INVITRO_WEB_PORT ?? 8080),process.env.INVITRO_WEB_BIND || '127.0.0.1');
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => server.close());

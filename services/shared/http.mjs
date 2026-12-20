import { monitor } from '../../lib/service-metrics.mjs';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createServer } from 'node:http';
import { createPool, database } from './postgres.mjs';

export function config(name) {
  const file = process.env[`${name}_FILE`];
  return file ? readFileSync(file, 'utf8').trim() : process.env[name];
}

async function jsonBody(request, requestLimit) {
  if (Number(request.headers['content-length']) > requestLimit) return null;
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > requestLimit) return null;
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : undefined;
  } catch {
    return undefined;
  }
}

export function serve({ service, onPool, dbUrl, token, env, bind, port, routes, ready, accepts, requestLimit = 64 * 1024, scopedTokens = new Map(), uploads = new Set() }) {
  const origin = config('INVITRO_PUBLIC_ORIGIN');
  const publicOrigin = URL.parse(origin ?? '');
  if (!publicOrigin || !['https:', 'http:'].includes(publicOrigin.protocol) ||
      publicOrigin.origin !== origin || !dbUrl || !/^[a-f0-9]{64}$/.test(token ?? '')) {
    throw new Error('Public origin, database and service token are required');
  }
  const primary = Buffer.from(token);
  const credentials = new Map();
  for (const [path, secret] of scopedTokens) {
    if (!routes.has(path) || !/^[a-f0-9]{64}$/.test(secret ?? '') || secret === token) {
      throw new Error('Invalid scoped credential');
    }
    credentials.set(path, Buffer.from(secret));
  }
  const pool = createPool(dbUrl, service);
  pool.on('error', () => console.error(JSON.stringify({ service, event: 'idle_database_error' })));
  env.DB = database(pool, service);

  let activeUploads = 0;
  const observe = monitor(service,pool,routes,()=>typeof ready === 'function' ? ready(pool) : pool.query(ready),config('INVITRO_METRICS_TOKEN'));
  const server = createServer({ headersTimeout: 5000, requestTimeout: uploads.size ? 60000 : 10000 }, async (request, response) => {
    if (await observe(request,response)) return;
    const { method } = request;
    const url = new URL(publicOrigin);
    response.setHeader('Cache-Control', 'no-store');
    if (!request.url?.startsWith('/') || request.url.startsWith('//')) {
      response.writeHead(400).end();
      return;
    }
    const question = request.url.indexOf('?');
    url.pathname = question < 0 ? request.url : request.url.slice(0, question);
    url.search = question < 0 ? '' : request.url.slice(question);
    try {
      if (method === 'GET' && url.pathname === '/readyz') {
        if (typeof ready === 'function') await ready(pool);
        else await pool.query(ready);
        response.writeHead(204).end();
        return;
      }
      const route = routes.get(url.pathname);
      if (!route) {
        response.writeHead(404).end();
        return;
      }
      const expected = credentials.get(url.pathname) ?? primary;
      const received = Buffer.from(request.headers['x-invitro-service-token'] ?? '');
      if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
        response.writeHead(401, { 'X-Invitro-Service-Auth': 'rejected', Connection: 'close' }).end();
        return;
      }
      const handler = (method === 'GET' || method === 'POST') && route[method];
      if (!handler) {
        response.writeHead(405, { Allow: Object.keys(route).join(', ') }).end();
        return;
      }
      const multipart = method === 'POST' && uploads.has(url.pathname);
      let body;
      if (method === 'POST') {
        if (request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== (multipart ? 'multipart/form-data' : 'application/json')) {
          response.writeHead(415, { Connection: 'close' }).end();
          return;
        }
        if (request.headers.origin !== publicOrigin.origin) {
          response.writeHead(403, { Connection: 'close' }).end();
          return;
        }
        if (multipart && activeUploads >= 2) {
          response.writeHead(503, { Connection: 'close', 'Retry-After': '5' }).end();
          return;
        }
        if (!multipart) body = await jsonBody(request, requestLimit);
        if (!multipart && !body) {
          response.writeHead(body === null ? 413 : 400, { Connection: 'close' }).end();
          return;
        }
      }
      if (!accepts(url, method, body)) {
        response.writeHead(404).end();
        return;
      }
      const headers = new Headers();
      for (const name of ['origin', 'cookie', 'cf-connecting-ip', 'authorization', 'content-type', 'range']) {
        if (request.headers[name]) headers.set(name, request.headers[name]);
      }
      let result;
      if (multipart) {
        activeUploads++;
        try {
          if (request.headers['content-length']) headers.set('Content-Length', request.headers['content-length']);
          result = await handler(new Request(url, { method, headers, body: Readable.toWeb(request), duplex: 'half' }), pool);
          if (!request.complete) response.setHeader('Connection', 'close');
        } finally {
          activeUploads--;
        }
      } else {
        result = await handler(new Request(url, { method, headers, body: body && JSON.stringify(body) }), pool);
      }
      for (const [name, value] of result.headers) if (name !== 'set-cookie') response.setHeader(name, value);
      const cookies = result.headers.getSetCookie();
      if (cookies.length) response.setHeader('Set-Cookie', cookies);
      response.writeHead(result.status);
      if (result.body) await pipeline(Readable.fromWeb(result.body), response);
      else response.end();
    } catch {
      console.error(JSON.stringify({ service, event: 'request_failed' }));
      if (!response.headersSent) response.writeHead(503, { Connection: 'close' }).end();
      else response.destroy();
    }
  });

  if (onPool) onPool(pool);
  server.listen(port, bind || '127.0.0.1');
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(async () => { await pool.end(); }));
  }
}

import { monitor } from '../../lib/service-metrics.mjs';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import pg from 'pg';

function config(name) {
  const file = process.env[`${name}_FILE`];
  return file ? readFileSync(file, 'utf8').trim() : process.env[name];
}

const connectionString = config('INVITRO_IDENTITY_DB_URL');
const secret = config('INVITRO_IDENTITY_TOKEN');
const digestPattern = /^[a-f0-9]{64}$/;
if (!connectionString || !digestPattern.test(secret ?? '')) {
  throw new Error('Identity needs its database connection and a service token');
}
const authorization = Buffer.from(`Bearer ${secret}`);
const pool = new pg.Pool({ connectionString, max: 8, application_name: 'invitro-identity',
  connectionTimeoutMillis: 2_000, statement_timeout: 2_000, query_timeout: 3_000 });
let nextLogAt = 0;
function logFailure() {
  if (Date.now() < nextLogAt) return;
  nextLogAt = Date.now() + 1000;
  console.error(JSON.stringify({ service: 'identity', event: 'lookup_failed' }));
}
pool.on('error', logFailure);

async function digestFrom(request) {
  if (Number(request.headers['content-length']) > 64) return null;
  let length = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 64) return null;
    chunks.push(chunk);
  }
  const digest = Buffer.concat(chunks).toString('utf8');
  return digestPattern.test(digest) ? digest : null;
}

const observe = monitor('identity',pool,new Set(['/v1/session/profile']),()=>pool.query("SELECT invitro_identity.find_profile(repeat('0',64))"));
const server = createServer({ headersTimeout: 5_000, requestTimeout: 10_000 }, async (request, response) => {
  if (await observe(request,response)) return;
  response.setHeader('Cache-Control', 'no-store');
  try {
    if (request.method === 'GET' && request.url === '/readyz') {
      await pool.query("SELECT invitro_identity.find_profile(repeat('0', 64))");
      response.writeHead(204).end();
      return;
    }
    if (request.method !== 'POST' || request.url !== '/v1/session/profile') {
      response.writeHead(404).end();
      return;
    }
    const received = Buffer.from(request.headers.authorization ?? '');
    if (received.length !== authorization.length || !timingSafeEqual(received, authorization)) {
      response.writeHead(401, { Connection: 'close' }).end();
      return;
    }
    const digest = await digestFrom(request);
    if (!digest) {
      response.writeHead(400, { Connection: 'close' }).end();
      return;
    }
    const { rows: [profile] } = await pool.query(
      'SELECT id, email, first, last, "position", agglomeration FROM invitro_identity.find_profile($1)', [digest],
    );
    if (!profile) {
      response.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ code: 'session_invalid' }));
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(profile));
  } catch {
    logFailure();
    response.writeHead(503, { Connection: 'close' }).end();
  }
});
server.listen(8092, process.env.INVITRO_IDENTITY_BIND || '127.0.0.1');
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(async () => { await pool.end(); }));
}

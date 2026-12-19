import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import * as participant from '../../app/api/participant/route.ts';
import * as games from '../../app/api/games/route.ts';
import { POST as reset } from '../../app/api/control/reset-registration/route.ts';
import { isParticipationAction, isParticipationRead } from '../../lib/participant/service-contract.ts';
import { env } from './environment.mjs';
import { createParticipationPool, participationDatabase } from './postgres.mjs';

function config(name) {
  const file = process.env[`${name}_FILE`];
  return file ? readFileSync(file, 'utf8').trim() : process.env[name];
}

const publicOrigin = URL.parse(config('INVITRO_PUBLIC_ORIGIN') ?? '');
const connectionString = config('INVITRO_PARTICIPATION_DB_URL');
const token = config('INVITRO_PARTICIPATION_TOKEN');
const mailUrl = config('MAIL_SERVICE_URL');
const mailToken = config('MAIL_SERVICE_TOKEN');
const otpSecret = config('MAIL_OTP_SECRET');
const validToken = value => /^[a-f0-9]{64}$/.test(value ?? '');
if (!publicOrigin || !['https:', 'http:'].includes(publicOrigin.protocol) ||
    publicOrigin.origin !== config('INVITRO_PUBLIC_ORIGIN') || !connectionString ||
    !validToken(token) || !mailUrl || !validToken(mailToken) || !otpSecret) {
  throw new Error('Participation needs its public origin, database, service and mail credentials');
}

const expected = Buffer.from(token);
const pool = createParticipationPool(connectionString);
pool.on('error', () => console.error(JSON.stringify({ service: 'participation', event: 'idle_database_error' })));
Object.assign(env, {
  DB: participationDatabase(pool),
  MAIL_SERVICE_URL: mailUrl,
  MAIL_SERVICE_TOKEN: mailToken,
  MAIL_OTP_SECRET: otpSecret,
  STUDIO_ACCESS_TOKEN: config('STUDIO_ACCESS_TOKEN'),
  STUDIO_LOGIN: config('STUDIO_LOGIN'),
  STUDIO_PASSWORD: config('STUDIO_PASSWORD'),
});

const routes = new Map([
  ['/api/participant', { GET: participant.GET, POST: participant.POST }],
  ['/api/games', { GET: games.GET, POST: games.POST }],
  ['/api/control/reset-registration', { POST: reset }],
]);
const requestLimit = 64 * 1024;
async function jsonBody(request) {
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

const server = createServer({ headersTimeout: 5000, requestTimeout: 10000 }, async (request, response) => {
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
      await pool.query(`
        SELECT 1 FROM lottery_settings, participants, sessions, codes, tickets, ticket_mail,
          cancelled_tickets, game_rounds, game_completions LIMIT 0
      `);
      response.writeHead(204).end();
      return;
    }
    const route = routes.get(url.pathname);
    if (!route) {
      response.writeHead(404).end();
      return;
    }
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
    let body;
    if (method === 'POST') {
      if (request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
        response.writeHead(415, { Connection: 'close' }).end();
        return;
      }
      if (request.headers.origin !== publicOrigin.origin) {
        response.writeHead(403, { Connection: 'close' }).end();
        return;
      }
      body = await jsonBody(request);
      if (!body) {
        response.writeHead(body === null ? 413 : 400, { Connection: 'close' }).end();
        return;
      }
    }
    if (url.pathname === '/api/participant' && (method === 'POST'
      ? !isParticipationAction(body.action) : !isParticipationRead(url))) {
      response.writeHead(404).end();
      return;
    }
    const headers = new Headers();
    for (const name of ['origin', 'cookie', 'cf-connecting-ip', 'authorization', 'content-type']) {
      if (request.headers[name]) headers.set(name, request.headers[name]);
    }
    const result = await handler(new Request(url, { method, headers, body: body && JSON.stringify(body) }));
    for (const [name, value] of result.headers) if (name !== 'set-cookie') response.setHeader(name, value);
    const cookies = result.headers.getSetCookie();
    if (cookies.length) response.setHeader('Set-Cookie', cookies);
    response.writeHead(result.status).end(Buffer.from(await result.arrayBuffer()));
  } catch {
    console.error(JSON.stringify({ service: 'participation', event: 'request_failed' }));
    if (!response.headersSent) response.writeHead(503, { Connection: 'close' }).end();
    else response.destroy();
  }
});

server.listen(8093, process.env.INVITRO_PARTICIPATION_BIND || '127.0.0.1');
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(async () => { await pool.end(); }));
}

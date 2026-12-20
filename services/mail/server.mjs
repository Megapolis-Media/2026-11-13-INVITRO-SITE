import { runtime } from '../../lib/service-metrics.mjs';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createHttpMetrics, metricsContentType } from '../../lib/observability.mjs';
import { receiptCache, suppressed } from './receipts.mjs';
import { Undeliverable, mailConfigured, sendMail } from '../../lib/mail/transport.ts';

const metrics = createHttpMetrics('mail');
const maxBytes = 4 * 1024 * 1024;
const maxConcurrent = 8;
const sink = process.env.INVITRO_MAIL_MODE === 'sink';
const mailbox = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const mailToken = secret('INVITRO_MAIL_TOKEN_FILE', 'invitro_mail_token');
const metricsToken = secret('INVITRO_METRICS_TOKEN_FILE', 'invitro_metrics_token');
const config = {
  MAIL_FROM: process.env.MAIL_FROM,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASSWORD: process.env.SMTP_PASSWORD,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
};
const reconcile = process.env.INVITRO_DELIVERY_REPORTS==='1' && !sink && config.SMTP_PASSWORD;
const receipts = reconcile ? receiptCache(config) : null;
let active = 0;

function secret(variable, name) {
  const value = readFileSync(process.env[variable] || `/run/secrets/${name}`, 'utf8').trim();
  if (!/^[\da-f]{64}$/.test(value)) throw new Error(`Invalid ${name}`);
  return Buffer.from(`Bearer ${value}`);
}

function authorized(header, expected) {
  const received = Buffer.from(header ?? '');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

async function messageBody(request) {
  if (Number(request.headers['content-length']) > maxBytes) return null;
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > maxBytes) return null;
    chunks.push(chunk);
  }
  const message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!message || typeof message.to !== 'string' || message.to.length > 254 || !mailbox.test(message.to) ||
      typeof message.subject !== 'string' || !message.subject.trim() || /[\r\n]/.test(message.subject) ||
      typeof message.text !== 'string') {
    throw new TypeError('Invalid message');
  }
  const { to, subject, text, html, idempotencyKey, attachments, attempted } = message;
  if (attempted!==undefined && (!Number.isSafeInteger(attempted) || !/^\d{13}$/.test(String(attempted))))
    throw new TypeError('Invalid attempt');
  if (attachments !== undefined && (!Array.isArray(attachments) || attachments.some(item =>
    !item || typeof item.filename !== 'string' || typeof item.content !== 'string' || typeof item.contentType !== 'string' ||
    (item.cid !== undefined && typeof item.cid !== 'string')))) throw new TypeError('Invalid attachment');
  if ((html !== undefined && typeof html !== 'string') ||
      (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' ||
        !/^[a-z0-9._-]{1,128}$/i.test(idempotencyKey)))) throw new TypeError('Invalid message');
  return {
    to, subject, text, html, idempotencyKey, attempted,
    attachments: attachments?.map(({ filename, content, contentType, cid }) => ({ filename, content, contentType, cid })),
  };
}

const server = createServer({ requestTimeout: 15_000 }, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method === 'GET' && request.url === '/healthz') {
    response.writeHead(sink || mailConfigured(config) ? 204 : 503).end();
    return;
  }
  if (request.method === 'GET' && request.url === '/metrics' && authorized(request.headers.authorization, metricsToken)) {
    response.writeHead(200, { 'Content-Type': metricsContentType }).end(metrics.render()+runtime('mail',sink || mailConfigured(config))+
        (receipts ? 'invitro_mail_report_timestamp_seconds '+Math.floor(receipts.updated()/1000)+'\n' : ''));
    return;
  }
  if (request.method==='GET' && request.url==='/receipts') {
    if (!authorized(request.headers.authorization,mailToken)) return response.writeHead(401).end();
    return response.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(receipts?.entries() ?? []));
  }
  if (request.method !== 'POST' || request.url !== '/send') {
    response.writeHead(404).end();
    return;
  }

  const requestId = randomUUID();
  const started = metrics.start();
  let status = 503;
  try {
    if (!authorized(request.headers.authorization, mailToken)) {
      status = 401;
    } else if (request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
      status = 415;
    } else if (active >= maxConcurrent) {
      status = 429;
      response.setHeader('Retry-After', '1');
    } else {
      active++;
      try {
        const message = await messageBody(request).catch(() => undefined);
        if (message) {
          try {
            if (!sink) await sendMail(config,message);
            status = 204;
          } catch (error) {
            if (message.attempted && (error instanceof Undeliverable ||
                (reconcile && await suppressed(config,message.to)))) {
              status = 422;
              response.setHeader('X-Invitro-Delivery','undelivered');
            } else throw error;
          }
        } else {
          status = message === null ? 413 : 400;
        }
      } finally {
        active--;
      }
    }
  } catch {
    status = 503;
  } finally {
    metrics.finish(started, '/send', 'POST', status, requestId);
    if (!request.complete) response.setHeader('Connection', 'close');
    response.writeHead(status, { 'X-Request-Id': requestId }).end();
  }
});

server.listen(8090, process.env.INVITRO_MAIL_BIND || '127.0.0.1');
process.on('SIGTERM', () => server.close());

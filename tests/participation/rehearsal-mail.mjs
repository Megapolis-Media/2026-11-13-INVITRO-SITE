import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const native = process.env.INVITRO_NATIVE_TEST === '1';
const expected = 'Bearer ' + (native ? process.env.TEST_MAIL_TOKEN : readFileSync('/run/secrets/invitro_mail_token', 'utf8').trim());
const mailbox = [];
createServer(async (request, response) => {
  if (request.method === 'GET' && request.url === '/messages') {
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(mailbox));
    return;
  }
  if (request.method !== 'POST' || request.url !== '/send' || request.headers.authorization !== expected) {
    response.writeHead(404).end();
    return;
  }
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { to, text, attachments = [], idempotencyKey } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!to.endsWith('@example.invalid')) {
      response.writeHead(400).end();
      return;
    }
    if (process.env.TEST_RELAY === '1') {
      const accepted = await fetch('http://mail:8090/send',{
        method:'POST', headers:{Authorization:expected, 'Content-Type':'application/json'},body:Buffer.concat(chunks),
      });
      if (accepted.status !== 204) return response.writeHead(503).end();
    }
    mailbox.push({ to, text, idempotencyKey, attachments: attachments.map(file => file.filename) });
    response.writeHead(204).end();
  } catch {
    response.writeHead(400).end();
  }
}).listen(native ? Number(process.env.TEST_MAIL_PORT) : 8090, native ? '127.0.0.1' : '0.0.0.0');

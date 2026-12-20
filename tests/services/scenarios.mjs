import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { sendMail } from '../../lib/mail/transport.ts';

const publicRead = 'http://127.0.0.1:18481';
const mail = 'http://127.0.0.1:18482';
const identity = 'http://127.0.0.1:18483';
const mailToken = await readFile('work/microservices-rehearsal/mail.token', 'utf8');
const metricsToken = await readFile('work/microservices-rehearsal/metrics.token', 'utf8');
const identityToken = await readFile('work/microservices-rehearsal/identity.token', 'utf8');
const message = { to: 'fixture@example.invalid', subject: 'Проверка', text: 'Тест с фиктивными данными.' };
const request = (base, path, init) => fetch(base + path, { ...init, signal: AbortSignal.timeout(6_000) });

test('database adapters have only the grants required by their own service', () => {
  const permissions = execFileSync('docker', [
    'compose', '-f', 'deploy/microservices/compose.rehearsal.yaml', 'exec', '-T', 'postgres',
    'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', 'rehearsal_owner', '-d', 'invitro_rehearsal', '-c', `
      SELECT has_table_privilege('rehearsal_reader', 'invitro_public.lottery_snapshot', 'SELECT'),
             has_table_privilege('rehearsal_reader', 'public.participants', 'SELECT'),
             has_table_privilege('rehearsal_reader', 'public.tickets', 'UPDATE'),
             has_function_privilege('rehearsal_reader', 'invitro_identity.find_profile(text)', 'EXECUTE'),
             has_function_privilege('rehearsal_identity', 'invitro_identity.find_profile(text)', 'EXECUTE'),
             has_table_privilege('rehearsal_identity', 'public.sessions', 'SELECT'),
             has_table_privilege('rehearsal_identity', 'public.participants', 'SELECT');
    `,
  ], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(permissions.trim(), 't|f|f|f|t|f|f');
});

test('identity returns a profile only for an active session and an authenticated service', async () => {
  assert.equal((await request(identity, '/readyz')).status, 204);
  const lookup = (digest, token = identityToken) => request(identity, '/v1/session/profile', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' }, body: digest,
  });
  assert.equal((await lookup('1'.repeat(64), 'incorrect')).status, 401);
  assert.equal((await lookup('not-a-digest')).status, 400);
  assert.equal((await lookup('1'.repeat(65))).status, 400);
  for (const digit of ['2', '3']) {
    const invalid = await lookup(digit.repeat(64));
    assert.equal(invalid.status, 404);
    assert.deepEqual(await invalid.json(), { code: 'session_invalid' });
  }
  const active = await lookup('1'.repeat(64));
  assert.equal(active.status, 200);
  assert.equal(active.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await active.json(), {
    id: 'fixture-1', email: 'fixture@example.invalid', first: 'Тест', last: 'Участник',
    position: '', agglomeration: 'Тестовый регион',
  });
});

test('public reads preserve the browser contracts and expose no write routes', async () => {
  assert.equal((await request(publicRead, '/readyz')).status, 204);
  const event = await request(publicRead, '/api/event');
  assert.equal(event.status, 200);
  assert.equal(event.headers.get('cache-control'), 'no-store');
  const snapshot = await event.json();
  assert.equal(snapshot.mode, 'before');
  assert.equal(snapshot.revision, 0);
  assert.equal(new URL(snapshot.config.radioUrl).port, '');
  assert.ok(Number.isInteger(snapshot.serverTime));
  const stats = await (await request(publicRead, '/api/lottery/stats')).json();
  assert.deepEqual({ ...stats, updatedAt: undefined }, {
    registeredTickets: 3, registeredParticipants: 2, totalTickets: 1458,
    totalParticipants: 729, registrationOpen: true, updatedAt: undefined,
  });
  assert.ok(Number.isFinite(Date.parse(stats.updatedAt)));
  assert.deepEqual(await (await request(publicRead, '/api/metrika')).json(),
    { counter: { counterId: '12345678', webvisor: true } });
  const head = await request(publicRead, '/api/event', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await request(publicRead, '/api/event', { method: 'POST' })).status, 405);
  for (const path of ['/api/participant', '/api/control', '/api/studio', '/api/event/media/fake']) {
    assert.equal((await request(publicRead, path)).status, 404);
  }
});

test('mail uses only the internal authenticated adapter and the test sink', async () => {
  assert.equal((await request(mail, '/healthz')).status, 204);
  const metrics = () => request(mail, '/metrics', { headers: { Authorization: `Bearer ${metricsToken}` } });
  const acceptedCount = text => Number(text.match(/invitro_http_requests_total\{service="mail",route="\/send",method="POST",status="204"\} (\d+)/)?.[1] ?? 0);
  const acceptedBefore = acceptedCount(await (await metrics()).text());
  const send = (body, token = mailToken, contentType = 'application/json') => request(mail, '/send', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': contentType },
    body: JSON.stringify(body),
  });
  assert.equal((await send(message, 'wrong')).status, 401);
  assert.equal((await send(message, mailToken, 'text/plain')).status, 415);
  assert.equal((await send({ ...message, to: 'fixture@example.invalid,other@example.invalid' })).status, 400);
  assert.equal((await send({ ...message, text: 'x'.repeat(4 * 1024 * 1024) })).status, 413);
  await sendMail({ MAIL_SERVICE_URL: mail, MAIL_SERVICE_TOKEN: mailToken }, message);
  assert.equal((await request(mail, '/metrics')).status, 404);
  const stats = await metrics();
  assert.equal(stats.status, 200);
  assert.equal(acceptedCount(await stats.text()), acceptedBefore + 1);
});

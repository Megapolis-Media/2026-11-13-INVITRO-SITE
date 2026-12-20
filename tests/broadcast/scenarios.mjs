import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildService } from '../../services/shared/build.mjs';
import { randomToken, temporaryDatabase } from '../services/local-postgres.mjs';

const origin = 'https://invitro.test';
const digest = value => createHash('sha256').update(value).digest('hex');
const studioKey = randomToken();
const studio = { Authorization: 'Bearer ' + studioKey };
const autoKey = randomBytes(32).toString('base64url');
const auto = { Authorization: 'Bearer ' + autoKey };

test('broadcast behind the actual web handlers with isolated PostgreSQL, identity and fake mail', async t => {
  const { sql, login, start } = await temporaryDatabase(t);
  for (const name of ['identity', 'broadcast', 'broadcast']) {
    sql(await readFile('deploy/microservices/' + name + '.sql', 'utf8'));
  }
  const cookie = 'invitro_session=' + randomToken();
  const other = 'invitro_session=' + randomToken();
  sql(`INSERT INTO participants(id,email,first,last,position,created) VALUES
    ('one','actor@example.invalid','Первый','Участник','Тест',0),
    ('two','second@example.invalid','Второй','Участник','Тест',0);
    INSERT INTO sessions(hash,"user",expires) VALUES
    ('${digest(cookie.split('=')[1])}','one',${Date.now()+600000}),
    ('${digest(other.split('=')[1])}','two',${Date.now()+600000});
    INSERT INTO media VALUES ('upload','one','private','recording','audio/webm','greeting',5,1,1);`);

  const identityToken = randomToken(), broadcastToken = randomToken(), mailToken = randomToken();
  const identity = await start('services/identity/server.mjs', 8092, {
    INVITRO_IDENTITY_TOKEN: identityToken, INVITRO_IDENTITY_DB_URL: login('invitro_identity_reader'),
  });
  const messages = [];
  let refuse = true;
  const sink = createServer(async (req, res) => {
    if (req.url !== '/send' || req.headers.authorization !== 'Bearer ' + mailToken) return res.writeHead(401).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const mail = JSON.parse(Buffer.concat(chunks).toString());
    if (refuse || mail.to !== 'test@example.invalid') return res.writeHead(503).end();
    messages.push(mail);
    res.writeHead(204).end();
  }).listen(0, '127.0.0.1');
  await once(sink, 'listening');
  t.after(() => sink.close());
  await buildService(new URL('../../services/broadcast/server.mjs', import.meta.url));
  const service = await start('services/broadcast/dist/server.mjs', 8094, {
    INVITRO_PUBLIC_ORIGIN: origin, STUDIO_ACCESS_TOKEN: studioKey,
    INVITRO_BROADCAST_TOKEN: broadcastToken, INVITRO_BROADCAST_DB_URL: login('invitro_broadcast'),
    INVITRO_IDENTITY_SERVICE_URL: identity, INVITRO_IDENTITY_SERVICE_TOKEN: identityToken,
    MAIL_SERVICE_URL: 'http://127.0.0.1:' + sink.address().port, MAIL_SERVICE_TOKEN: mailToken,
  });
  assert.equal(sql(`SELECT has_table_privilege('test_invitro_broadcast','tickets','UPDATE'),
    has_table_privilege('test_invitro_broadcast','codes','SELECT'),
    has_table_privilege('test_invitro_broadcast','sessions','SELECT'),
    has_column_privilege('test_invitro_broadcast','participants','email','SELECT'),
    has_column_privilege('test_invitro_broadcast','media','key','SELECT'),
    has_column_privilege('test_invitro_broadcast','broadcast_posts','body','UPDATE')`),'f|f|f|f|f|f');

  await buildService(new URL('./gateway.mjs', import.meta.url), resolve('work/broadcast-gateway.mjs'), new URL('../../services/broadcast/build.mjs', import.meta.url));
  const api = await import('../../work/broadcast-gateway.mjs');
  let budget = 12;
  Object.assign(api.env, {
    INVITRO_BROADCAST_TOKEN: broadcastToken, INVITRO_BROADCAST_URL: service,
    STUDIO_ACCESS_TOKEN: studioKey, AUTODJ_READ_TOKEN_SHA256: digest(autoKey),
    AUTODJ_RATE_LIMIT: { limit: async ({key}) => {
      assert.equal(key, 'inbox');
      return { success: budget-- > 0 };
    } },
  });
  // No local DB in the gateway. A silent fallback cannot make any of the positive tests pass.
  const call = (handler, path, headers, body) => handler(new Request(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.1', ...headers },
    body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
  }));
  const send = (values = {}, session = cookie, extra = {}) => {
    const form = new FormData();
    for (const [k,v] of Object.entries({ id: randomUUID(), kind: 'greeting', name: 'Чужое имя',
      recipient: 'Коллеги', consent: 'true', body: 'С праздником!', ...values })) form.set(k, v);
    return call(api.message, '/api/messages', { Cookie: session, ...extra }, form);
  };
  const legacy = (body, session = cookie) => call(api.participant, '/api/participant', {Cookie: session}, body);
  const inbox = query => call(api.inbox, '/api/studio' + query, studio);
  const dj = (query, headers = auto) => call(api.autoDJ, '/api/autodj/v1/inbox?section=' + query, headers);
  const repeat = (count, fn) => Promise.all(Array.from({length: count}, (_, i) => fn(i)));
  const statuses = responses => responses.map(r => r.status).sort();
  const order = { kind: 'order', track: 'Новогоднее радио', recipient: 'Редактор радио' };
  const card = { kind: 'postcard', email: 'test@example.invalid', template: 'snow-mail', body: '<b>Личное</b>' };

  assert.equal((await fetch(service + '/api/studio', {headers: studio})).status,401);
  assert.equal((await fetch(service + '/api/games')).status,404);
  assert.equal((await fetch(service + '/api/participant', {method:'POST',
    headers:{Origin:origin, 'Content-Type':'application/json','X-Invitro-Service-Token':broadcastToken},
    body:JSON.stringify({action:'reward'})})).status,404);
  assert.equal((await send({},'')).status,401);
  assert.equal((await send(card,'')).status,401);
  assert.equal((await send({},cookie,{ Origin:'https://other.invalid' })).status,403);
  assert.equal((await send({consent:'false'})).status,400);
  assert.equal((await send({...card,email:'a,b@example.invalid'})).status,400);
  assert.equal((await call(api.inbox, '/api/studio?section=greetings', auto)).status,403);
  assert.equal((await dj('greetings', studio)).status,401);
  assert.equal((await dj('orders', {})).status,401);
  assert.equal(budget,12);

  const id = randomUUID();
  const duplicates = await repeat(8, () => send({id, agglomeration:'Москва'}));
  assert.deepEqual(statuses(duplicates),Array(8).fill(200));
  assert.equal(sql("SELECT count(*) FROM broadcast_posts WHERE state='saved'"),'1');
  assert.equal((await send({id},other)).status,409);
  assert.equal((await send({id},cookie,{'CF-Connecting-IP':'192.0.2.2'})).status,200);

  const cardId = randomUUID();
  assert.equal((await (await send({...card,id:cardId})).json()).delivery,'queued');
  refuse = false;
  const retries = await repeat(6, () => call(api.retry, '/api/studio', studio, {id:cardId}));
  assert.deepEqual(statuses(retries), Array(6).fill(200));
  assert.equal(messages.length,1);
  assert.equal(messages[0].idempotencyKey,'postcard-' + cardId);
  assert.match(messages[0].html,/&lt;b&gt;Личное&lt;\/b&gt;/);
  assert.equal(messages[0].attachments[0].filename,'snow-mail.jpg');
  assert.equal((await (await send({...card,id:cardId})).json()).delivery,'sent');
  assert.equal(messages.length,1);

  const limited = await repeat(8, i => send({},cookie,{'CF-Connecting-IP':'192.0.2.'+(i+2)}));
  assert.deepEqual(statuses(limited), [200,200,200,429,429,429,429,429]);
  assert.equal((await send({id})).status,200);
  const orders = await repeat(7, () => send(order,'',{'CF-Connecting-IP':'192.0.2.30'}));
  assert.deepEqual(statuses(orders), [200,200,200,200,200,429,429]);
  const contact = {action:'contact',body:'Вопрос',email:'reply@example.invalid'};
  const contacts = await repeat(7, () => legacy(contact));
  assert.deepEqual(statuses(contacts),[200,200,200,200,200,429,429]);
  assert.equal((await legacy({action:'message',mediaId:'upload'},other)).status,400);
  assert.equal((await legacy({action:'message',mediaId:'upload'})).status,200);
  const chat = await repeat(8, () => legacy({action:'message',kind:'organizers',body:'Сообщение'}));
  assert.deepEqual(statuses(chat),[200,200,200,200,429,429,429,429]);

  const queue = await (await inbox('?section=greetings')).json();
  assert.deepEqual(queue.counts,{greetings:5,orders:5,postcards:1,messages:9,files:1});
  assert.equal(queue.rows.find(row=>row.id===id).sender,'Первый Участник');
  assert.equal((await (await inbox('?section=greetings&filter=media')).json()).total,1);
  assert.equal((await (await inbox('?section=postcards&filter=sent')).json()).total,1);
  assert.doesNotMatch(await (await inbox('')).text(), /Личное|snow-mail|actor@example/);
  assert.equal((await dj('postcards')).status,400);
  const first = await (await dj('orders&limit=2')).json();
  assert.equal(first.has_more,true);
  const next = await (await dj('orders&limit=3&' + new URLSearchParams(first.next))).json();
  assert.equal(new Set([...first.rows,...next.rows].map(row=>row.source_id)).size,5);
  const greetings = await (await dj('greetings')).json();
  assert.equal(greetings.rows.length,4);
  assert.doesNotMatch(JSON.stringify(greetings),/Личное|@|upload|Сообщение/);
  while (budget > 0) assert.equal((await dj('orders')).status,200);
  assert.equal((await dj('greetings')).status,429);

  sql('DELETE FROM sessions');
  assert.equal((await send()).status,401);
  api.env.INVITRO_BROADCAST_TOKEN = randomToken();
  assert.equal((await send(order,'')).status,503);
  assert.equal(sql('SELECT count(*) FROM broadcast_posts'),'10');
});

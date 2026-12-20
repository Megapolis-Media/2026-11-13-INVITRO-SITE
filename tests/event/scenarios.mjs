import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import test from 'node:test';
import { defaultConfig } from '../../lib/event/config.ts';
import { buildService } from '../../services/shared/build.mjs';
import { nativeParticipation } from '../participation/native.mjs';
import { randomToken } from '../services/local-postgres.mjs';

const origin = 'https://invitro.test';
const studio = 'participation-rehearsal-studio-key';
const operator = { Authorization: 'Basic ' + Buffer.from(':' + studio).toString('base64') };
const json = async (response, status = 200) => {
  const text = await response.text();
  assert.equal(response.status, status, text.slice(0, 200));
  return JSON.parse(text);
};
const post = (body, token) => ({
  method: 'POST', body: JSON.stringify(body),
  headers: { 'X-Invitro-Service-Token': token, 'Content-Type': 'application/json', Origin: origin },
});
const winner = (ticket, place = 1) => ({
  ticket, place, prize: 'Подарок', avatar: '', name: 'Чужое имя', email: 'private@example.invalid',
});
const config = (...winners) => ({ ...defaultConfig, winners, mode: 'live', privateNote: 'do-not-publish' });

test('event editor, participation, signed overlay, public read and reset share a guarded PostgreSQL registry', async t => {
  const { sql, service, token, mail, drawToken, start, login } = await nativeParticipation(t);
  for (const migration of ['event', 'event', 'public-read']) {
    sql(await readFile('deploy/microservices/' + migration + '.sql', 'utf8'));
  }
  sql(`INSERT INTO participants(id,email,first,last,agglomeration,created)
    SELECT 'u'||i, 'test'||i||'@example.invalid', 'Имя', i::text, 'Москва', 0 FROM generate_series(112,211) i;
    INSERT INTO tickets(id,"user",kind,created) SELECT i,'u'||i,'registration',0 FROM generate_series(112,211) i;`);
  const publicSite = await start('services/public-read/start.mjs', 8091, {
    INVITRO_PUBLIC_READ_DB_URL: login('invitro_public_reader'),
  });
  const readPublic = async () => json(await fetch(publicSite + '/api/event'));

  // Pause one lookup after participation returns so a reset can commit before the editor writes.
  let waitForBoth, onLookup, calls = 0, unavailable = false;
  const proxy = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (req.url !== '/internal/v1/draw' || req.headers.cookie || req.headers.authorization ||
        req.headers['x-invitro-service-token'] !== drawToken || req.method !== 'POST') return res.writeHead(401).end();
    calls++;
    if (unavailable) return res.writeHead(503).end();
    const result = await fetch(service + req.url, post(JSON.parse(Buffer.concat(chunks).toString()), drawToken));
    const text = await result.text();
    if (waitForBoth) await waitForBoth();
    if (onLookup) {
      const task = onLookup;
      onLookup = undefined;
      await task();
    }
    res.writeHead(result.status, { 'Content-Type': 'application/json' }).end(text);
  }).listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => proxy.close());
  const eventToken = randomToken();
  await buildService(new URL('../../services/event/server.mjs', import.meta.url));
  const event = await start('services/event/dist/server.mjs', 8095, {
    INVITRO_PUBLIC_ORIGIN: origin, STUDIO_ACCESS_TOKEN: studio,
    INVITRO_EVENT_DB_URL: login('invitro_event'), INVITRO_EVENT_TOKEN: eventToken,
    INVITRO_DRAW_TOKEN: drawToken, INVITRO_DRAW_URL: 'http://127.0.0.1:' + proxy.address().port,
  });
  await buildService(new URL('./gateway.mjs', import.meta.url), resolve('work/event-gateway.mjs'),
    new URL('../../services/event/build.mjs', import.meta.url));
  const api = await import('../../work/event-gateway.mjs');
  Object.assign(api.env, {
    STUDIO_ACCESS_TOKEN: studio, INVITRO_PARTICIPATION_URL: service, INVITRO_PARTICIPATION_TOKEN: token,
    INVITRO_EVENT_URL: event, INVITRO_EVENT_TOKEN: eventToken,
  });
  const call = (handler, path, body, headers = operator) => handler(new Request(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Origin: origin, Cookie: 'private=test', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  const control = (query = '') => call(api.control, '/api/control' + query);
  const update = body => call(api.update, '/api/control', body);
  const show = ticket => update({ action: 'overlay', visible: true, ticket });
  const save = (revision, data, action = 'save') => update({ action, revision, config: data });
  const reset = ticket => call(api.reset, '/api/control/reset-registration', { ticket, participant: 'u' + ticket });
  const settings = groups => call(api.settings, '/api/admin', { action: 'settings', groups, open: true });
  const count = () => sql('SELECT count(*) FROM event_audit');
  assert.equal(sql(`SELECT has_table_privilege('test_invitro_event','participants','SELECT'),
    has_table_privilege('test_invitro_event','tickets','SELECT'),
    has_table_privilege('test_invitro_event','sessions','SELECT'),
    has_table_privilege('test_invitro_event','tickets','UPDATE'),
    has_table_privilege('test_invitro_event','lottery_settings','UPDATE'),
    has_table_privilege('test_invitro_event','event_audit','DELETE')`), 'f|f|f|f|f|f');
  assert.equal((await fetch(event + '/api/control', { headers: operator })).status, 401);
  assert.equal((await fetch(event + '/api/admin')).status, 404);
  assert.equal((await call(api.control, '/api/control', undefined, {})).status, 401);
  assert.equal((await call(api.admin, '/api/admin', undefined, {})).status, 401);
  assert.equal((await call(api.update, '/api/control', {}, { ...operator, Origin: 'https://else.invalid' })).status, 403);
  const draw = (body, key = drawToken) => fetch(service + '/internal/v1/draw', post(body, key));
  assert.equal((await draw({ ids: [112] }, token)).status, 401);
  assert.equal((await draw({ ids: Array(101).fill(112) })).status, 400);
  assert.equal((await draw({ ids: [112], digit: 1 })).status, 400);
  assert.equal((await draw({ digit: 0 })).status, 400);
  const selected = await json(await draw({ ids: [112] }));
  assert.deepEqual(Object.keys(selected[0]).sort(), ['agglomeration','id','kind','name']);
  assert.equal((await fetch(service + '/api/admin', {
    headers: { ...operator, 'X-Invitro-Service-Token': drawToken },
  })).status, 401);
  assert.equal((await fetch(service + '/api/control/reset-registration', post({ticket:112}, drawToken))).status, 401);

  const report = await json(await call(api.admin, '/api/admin'));
  assert.equal(report.counts.tickets, 100);
  assert.equal(report.mailReady, true);
  assert.equal((await json(await settings(13))).config.open, 1);
  await Promise.all([settings(14), settings(17), settings(15)]);
  assert.equal((await json(await call(api.admin, '/api/admin'))).config.groups, 17);
  await json(await settings(13), 400);
  sql("INSERT INTO ticket_mail(ticket,state) SELECT id,'pending' FROM tickets WHERE id BETWEEN 120 AND 124");
  const retry = () => call(api.settings, '/api/admin', {action:'retryMail'});
  await Promise.all([retry(), retry()]).then(results => Promise.all(results.map(r => json(r))));
  assert.equal(sql("SELECT count(*) FROM ticket_mail WHERE state='sent'"),'5');
  assert.equal((await (await fetch(mail+'/messages')).json()).length,5);
  const metrika = '/api/admin/metrika';
  const counter = {counterId:'123456789',enabled:true,webvisor:false};
  assert.equal((await call(api.metrika,metrika,undefined,{})).status,401);
  assert.deepEqual(await json(await call(api.counter,metrika,counter)),counter);
  await json(await call(api.counter,metrika,{...counter,counterId:'abc'}),400);
  assert.deepEqual(await json(await call(api.metrika,metrika)),counter);
  assert.deepEqual(await json(await fetch(publicSite+'/api/metrika')),{counter:{counterId:counter.counterId,webvisor:false}});
  await json(await call(api.counter,metrika,{...counter,enabled:false}));
  const registry = await json(await call(api.registry, '/api/control/export?q=1-111'));
  assert.equal(registry.rows[0].participant, 'u112');
  assert.equal((await call(api.registry, '/api/control/export?after=1.5')).status, 400);
  assert.equal((await json(await control('?ticket=1-111'))).name, 'Имя 112');
  assert.deepEqual((await json(await control('?drawn=1-123'))).matches.map(m => m.id), [124,133]);
  assert.equal((await json(await control('?round=1-111'))).matches.length, 10);
  await json(await control('?round=1-100'), 400);
  await json(await control('?ticket=1-999'), 404);
  assert.equal((await json(await control())).revision, 0);
  assert.equal((await call(api.overlay, '/api/overlay?expires=1', undefined, {})).status, 401);

  // Simultaneous first saves must create one revision and exactly one audit row.
  const barrier = Promise.withResolvers();
  let arrived = 0;
  waitForBoth = () => {
    if (++arrived === 2) barrier.resolve();
    return barrier.promise;
  };
  const competing = await Promise.all([save(0,config(winner(112))), save(0,config(winner(112)))]);
  waitForBoth = null;
  assert.equal(arrived,2);
  assert.deepEqual(competing.map(r=>r.status).sort(), [200,409]);
  assert.equal(count(), '1');
  const draft = await json(await control());
  assert.equal(draft.draft.winners[0].name, 'Имя 112');
  assert.equal(draft.published.winners.length, 0);
  assert.doesNotMatch(JSON.stringify(draft), /private@example|do-not-publish|Чужое имя/);
  assert.equal((await readPublic()).config.winners.length, 0);
  await json(await reset(112),409);
  await json(await save(1,config(winner(112),winner(113))),400);
  await json(await save(1,config(winner(112),winner(112,2))),400);
  await json(await save(1,config(winner(999))),404);
  await json(await save(1,config(null)),400);
  const all = Array.from({length:100}, (_,i) => winner(i+112,i+1));
  for (const item of all) item.prize = 'П'.repeat(200);
  const before = calls;
  const large = await json(await save(1,config(...all)));
  assert.equal(large.draft.winners.length, 100);
  assert.equal(calls - before, 1);
  const published = await json(await save(2,config(winner(112)),'publish'));
  assert.equal(published.revision,3);
  assert.equal(published.published.winners[0].agglomeration,'Москва');
  await json(await save(3,config()));
  await json(await reset(112),409);
  await new Promise(resolve => setTimeout(resolve,2100));
  const visible = await readPublic();
  assert.deepEqual(await json(await fetch(publicSite+'/api/metrika')),{counter:null});
  assert.equal(visible.mode,'live');
  assert.equal(visible.config.winners[0].ticket,112);
  assert.doesNotMatch(JSON.stringify(visible), /private@example|do-not-publish|Чужое имя|draft/);

  const link = new URL((await json(await update({ action: 'overlayLink' }))).url);
  assert.equal(link.origin,origin);
  const overlay = () => call(api.overlay,'/api/overlay'+link.search,undefined,{});
  assert.equal((await json(await overlay())).visible,false);
  await json(await show(113));
  const screen = await json(await overlay());
  assert.equal(screen.number,'1-112');
  assert.equal(screen.visible,true);
  await json(await reset(113),409);
  await json(await update({action:'overlay',visible:false}));
  assert.equal((await json(await overlay())).visible,false);
  await json(await reset(113));
  await json(await show(113),404);

  // Invalidate a ticket between the HTTP lookup and the committing transaction.
  let resetStatus;
  onLookup = async () => { resetStatus = (await reset(114)).status; };
  await json(await save(4,config(winner(114)),'publish'),409);
  assert.equal(resetStatus,200);
  assert.equal((await json(await control())).revision,4);
  assert.equal(sql('SELECT count(*) FROM event_audit WHERE revision=5'),'0');
  onLookup = async () => { resetStatus = (await reset(115)).status; };
  await json(await show(115),409);
  assert.equal(resetStatus,200);
  assert.equal((await json(await overlay())).visible,false);
  const previous = count();
  sql(`CREATE FUNCTION refuse_event_update() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN RAISE EXCEPTION 'fixture_failure'; END $$;
       CREATE TRIGGER reject_update BEFORE UPDATE ON event_control FOR EACH ROW EXECUTE FUNCTION refuse_event_update();`);
  await json(await save(4,config()),503);
  assert.equal(count(),previous);
  assert.equal((await json(await control())).revision,4);
  unavailable = true;
  await json(await show(112),503);
  await json(await save(4,config(winner(112))),503);
  assert.equal(count(),previous);
  api.env.INVITRO_EVENT_TOKEN = randomToken();
  await json(await control(),503);
});

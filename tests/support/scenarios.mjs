import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildService } from '../../services/shared/build.mjs';
import { randomToken, temporaryDatabase } from '../services/local-postgres.mjs';
import { platform } from './mock.mjs';

const origin = 'https://invitro.test';
const digest = value => createHash('sha256').update(value).digest('hex');
const cookiePair = response => response.headers.get('set-cookie')?.split(';')[0];
const join = (...values) => values.filter(Boolean).join('; ');
const contact = {name:'Гость',email:'guest@example.invalid'};
const ticket = body => ({ subject:'Общий вопрос',body,clientRequestId:randomUUID() });

test('support gateway, PostgreSQL limits, guest recovery and account isolation with real identity and logout', async t => {
  const { sql, login, start } = await temporaryDatabase(t);
  for (const name of ['identity','participation','support','support']) {
    sql(await readFile('deploy/microservices/' + name + '.sql','utf8'));
  }
  const who = [randomToken(),randomToken(),randomToken()];
  sql(`INSERT INTO participants(id,email,first,last,created) VALUES
    ('first','first@example.invalid','Первый','Участник',0),
    ('second','second@example.invalid','Второй','Участник',0);
    INSERT INTO sessions(hash,"user",expires) VALUES
    ${who.map((token,i) => "('" + digest(token) + "','" + (i===2?'second':'first') + "'," + (Date.now()+600000) + ")").join(',')};`);
  const [first,device,second] = who.map(value => 'invitro_session=' + value);
  const identityToken = randomToken(), participationToken = randomToken(), serviceToken = randomToken(), key = randomToken();
  const mock = await platform(t,key,origin);
  const identity = await start('services/identity/server.mjs',8092,{
    INVITRO_IDENTITY_TOKEN:identityToken, INVITRO_IDENTITY_DB_URL:login('invitro_identity_reader'),
  });
  const entry = name => new URL('../../services/' + name + '/server.mjs', import.meta.url);
  await buildService(entry('participation'));
  const participation = await start('services/participation/dist/server.mjs',8093,{
    INVITRO_PUBLIC_ORIGIN:origin, INVITRO_PARTICIPATION_TOKEN:participationToken,
    INVITRO_PARTICIPATION_DB_URL:login('invitro_participation'), MAIL_OTP_SECRET:randomToken(),
    MAIL_SERVICE_URL:'http://127.0.0.1:1', MAIL_SERVICE_TOKEN:randomToken(),
  });
  await buildService(entry('support'));
  assert.doesNotMatch(await readFile('services/support/dist/server.mjs','utf8'), /lib\/games\//);
  const service = await start('services/support/dist/server.mjs',8097,{
    INVITRO_PUBLIC_ORIGIN:origin, INVITRO_SUPPORT_SERVICE_TOKEN:serviceToken,
    INVITRO_SUPPORT_DB_URL:login('invitro_support'), INVITRO_IDENTITY_SERVICE_URL:identity,
    INVITRO_IDENTITY_SERVICE_TOKEN:identityToken, INVITRO_SUPPORT_LOCAL_TEST:'1',
    INVITRO_SUPPORT_API_URL:mock.url, INVITRO_SUPPORT_API_KEY:key,
  });
  await buildService(new URL('./gateway.mjs', import.meta.url), resolve('work/support-gateway.mjs'), entry('support'));
  const api = await import('../../work/support-gateway.mjs');
  Object.assign(api.env,{ INVITRO_SUPPORT_SERVICE_TOKEN:serviceToken, INVITRO_SUPPORT_SERVICE_URL:service });
  const chat = (action, cookie, body, headers = {}) => {
    const method = body === undefined ? 'GET' : 'POST';
    return api[method](new Request(origin+'/support-api/'+action,{
      method,headers:{ Origin:origin, 'CF-Connecting-IP':'192.0.2.1','Content-Type':'application/json',
        Cookie:join('unrelated=unused',cookie), ...headers },
      body:body === undefined ? undefined : JSON.stringify(body),
    }),{params:Promise.resolve({path:action.split('?')[0].split('/')})});
  };
  async function check(response,status = 200) {
    assert.equal(response.status,status);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const text = await response.text();
    assert.ok(!text.includes(key) && !text.includes('visitorToken') && !text.includes('@example.invalid'));
    return JSON.parse(text);
  }
  assert.equal(sql(`SELECT has_table_privilege('test_invitro_support','sessions','SELECT'),
    has_table_privilege('test_invitro_support','participants','SELECT'),
    has_table_privilege('test_invitro_support','tickets','UPDATE'),
    has_table_privilege('test_invitro_support','support_guest_rate','SELECT'),
    has_table_privilege('test_invitro_support','support_guest_rate','UPDATE'),
    has_function_privilege('test_invitro_participation','invitro_support.consume(text,integer)','EXECUTE')`),'f|f|f|f|f|f');
  assert.equal((await fetch(service+'/v1/chat?path=session')).status,401);
  assert.equal((await fetch(service+'/v1/proof')).status,401);
  const challenge = randomToken();
  const proof = await check(await api.proof(new Request(origin+'/.well-known/support-bridge.json?challenge='+challenge)));
  assert.equal(proof.origin,origin);
  assert.ok(proof.proof === createHmac('sha256',digest(key)).update(challenge+'\n'+origin).digest('hex'));
  await check(await chat('session'),401);
  await check(await chat('tickets'),401);
  await check(await chat('session',null,contact,{ Origin:'https://other.invalid' }),403);
  await check(await chat('session',null,contact,{ 'Content-Type':'text/plain' }),415);
  await check(await chat('session',null,{...contact,kind:'account'}),400);
  await check(await chat('tickets',null,{body:'a'.repeat(82000)}),413);
  await check(await chat('tickets/0/messages'),404);
  assert.equal(mock.calls.length,0);

  const started = await chat('session',null,contact);
  const guest = cookiePair(started);
  assert.ok(guest?.startsWith('__Host-invitro-support-guest='));
  assert.ok(started.headers.get('set-cookie').includes('Path=/; Secure; HttpOnly; SameSite=Lax'));
  assert.equal((await check(started)).visitor.kind,'guest');
  assert.deepEqual(mock.calls.at(-1).input,{kind:'guest',...contact});
  assert.equal((await check(await chat('session',guest))).visitor.kind,'guest');
  assert.equal(mock.calls.at(-1).route,'/sessions/resume');
  const rotated = guest.split('.')[0]+'.'+'0'.repeat(64);
  const renewed = await chat('session',rotated);
  assert.ok(cookiePair(renewed)===guest);
  await check(renewed);
  await check(await chat('tickets',guest,{...ticket('Тест'),subject:'Другое'}),400);
  const created = await check(await chat('tickets',guest,ticket('Тест гостя')),201);
  const path = 'tickets/'+created.ticket.id+'/messages';
  await check(await chat(path,guest,{body:'Второй вопрос',clientMessageId:randomUUID()}),201);
  assert.equal((await check(await chat(path+'?after=0',guest))).messages.length,2);
  assert.equal(mock.calls.at(-1).query,'?limit=50&after=0');
  assert.deepEqual(await check(await chat('session/recovery-code',guest,{})),
    {recoveryCode:'ST23',expiresAt:mock.expiresAt});
  await check(await chat('session/recover',null,{recoveryCode:'AAAA'}),401);
  const recovered = await chat('session/recover',null,{recoveryCode:'st23'});
  assert.equal((await check(recovered)).visitor.kind,'guest');
  assert.equal((await check(await chat('tickets',cookiePair(recovered)))).tickets[0].id,created.ticket.id);

  const signedIn = await chat('session',join(first,guest),contact);
  const account = cookiePair(signedIn);
  assert.ok(account?.startsWith('__Host-invitro-support='));
  assert.equal((await check(signedIn)).visitor.kind,'account');
  assert.deepEqual(mock.calls.at(-1).input,{ kind:'account',name:'Первый Участник',email:'first@example.invalid',externalUserId:'first' });
  await check(await chat('session/recover',first,{recoveryCode:'ST23'}),409);
  await check(await chat(path,join(first,guest,account)),404);
  const mine = await check(await chat('tickets',join(first,account),ticket('Тест аккаунта')),201);
  assert.equal((await check(await chat('tickets',device))).tickets[0].id,mine.ticket.id);
  assert.deepEqual((await check(await chat('tickets',join(second,account,guest)))).tickets,[]);
  mock.sessions.delete(account.split('=')[1].split('.')[0]);
  const refreshed = await chat('tickets',join(first,account));
  assert.ok(cookiePair(refreshed)!==account);
  assert.equal((await check(refreshed)).tickets[0].id,mine.ticket.id);
  const logout = await fetch(participation+'/api/participant',{method:'POST',
    headers:{Origin:origin,Cookie:join(first,account,guest),'X-Invitro-Service-Token':participationToken,
      'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})});
  assert.equal(logout.status,200);
  assert.ok(logout.headers.getSetCookie().some(c=>c.startsWith('__Host-invitro-support=; Max-Age=0;')));
  assert.ok(!logout.headers.getSetCookie().some(c=>c.startsWith('__Host-invitro-support-guest=')));
  await check(await chat('tickets',join(first,account)),401);
  assert.equal((await check(await chat('tickets',join(first,guest,account)))).tickets[0].id,created.ticket.id);
  assert.equal((await check(await chat('tickets',join(device,guest)))).tickets[0].id,mine.ticket.id);

  const invalid = () => chat('session/recover',null,{recoveryCode:'ABCD'},{'CF-Connecting-IP':'192.0.2.2'});
  const calls = mock.calls.length;
  const results = await Promise.all(Array.from({length:16},invalid));
  assert.equal(results.filter(r => r.status===401).length,12);
  assert.equal(results.filter(r => r.status===429).length,4);
  assert.equal(mock.calls.length-calls,12);
  sql('UPDATE support_guest_rate SET expires=0');
  await check(await invalid(),401);
  assert.equal(sql("SELECT attempts FROM support_guest_rate"),'1');
  const codes = await Promise.all(Array.from({length:12},()=>chat('session/recovery-code',guest,{})));
  assert.ok(codes.every(r => r.status===200));
  await check(await chat('session/recovery-code',guest,{}),429);
  // A rejected internal credential must never reach the external support API.
  const before = mock.calls.length;
  api.env.INVITRO_SUPPORT_SERVICE_TOKEN = randomToken();
  await check(await chat('tickets',guest,ticket('Проверка маршрута')),503);
  assert.equal(mock.calls.length,before);
  await check(await chat('session',guest),503);
});

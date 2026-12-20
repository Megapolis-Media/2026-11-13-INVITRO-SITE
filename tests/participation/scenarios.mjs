import { completeGames } from './complete.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { WORDS } from '../../lib/games/words.ts';
import { MELODIES } from '../../lib/games/melodies.ts';

let service = 'http://127.0.0.1:18484';
let mail = 'http://127.0.0.1:18485';
const origin = 'https://invitro.test';
let token;
const email = 'participation@example.invalid';
const participantPath = '/api/participant';
const gamePath = '/api/games';
const adminPath = '/api/control/reset-registration';

let sql = input => execFileSync('docker', [
  'compose', '-f', 'deploy/microservices/compose.participation-rehearsal.yaml', 'exec', '-T', 'postgres',
  'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'rehearsal_owner', '-d', 'invitro_participation_test',
], { input, encoding: 'utf8', timeout: 10_000 }).trim();

function request(path, {body, cookie, headers} = {}) {
  return fetch(service + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'X-Invitro-Service-Token': token,
      'CF-Connecting-IP': '192.0.2.14',
      ...(cookie && {Cookie: cookie}),
      ...(body !== undefined && {'Content-Type': 'application/json', Origin: origin}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
}

async function json(response, expected = 200) {
  const data = await response.text();
  assert.equal(response.status, expected, data);
  return JSON.parse(data);
}

const mailbox = () => fetch(mail + '/messages').then(response => response.json());
const activeTickets = () => sql("SELECT count(*) FROM tickets WHERE kind='activity';");

test('isolated PostgreSQL preserves registration, both game rewards and reset over HTTP', async t => {
  if (process.env.INVITRO_NATIVE_TEST === '1') {
    const { nativeParticipation } = await import('./native.mjs');
    ({ sql, service, mail, token } = await nativeParticipation(t));
  } else {
    token = await readFile('work/microservices-rehearsal/participation.token', 'utf8');
  }
  assert.equal((await request('/readyz')).status, 204);
  assert.equal((await request(participantPath, {headers: {'X-Invitro-Service-Token': 'wrong'}})).status, 401);
  assert.equal((await request(participantPath, {body:{action:'code'}, headers:{Origin:'https://other.invalid'}})).status, 403);
  assert.equal((await request(participantPath, {body:{action:'deleteMedia'}})).status, 404);
  assert.equal((await request(participantPath+'?media=fixture')).status, 404);
  assert.equal((await request('/api/studio')).status, 404);
  assert.equal(sql(`
    SELECT has_table_privilege('rehearsal_participation', 'public.tickets', 'INSERT'),
           has_table_privilege('rehearsal_participation', 'public.tickets', 'UPDATE'),
           has_table_privilege('rehearsal_participation', 'public.media', 'INSERT'),
           has_table_privilege('rehearsal_participation', 'public.broadcast_posts', 'SELECT');
  `), 't|f|f|f');
  const totals = (await json(await request(gamePath))).totals;
  assert.deepEqual(totals, { yak: WORDS.length, pelsh: MELODIES.length });
  const requestCode = () => request(participantPath, {body:{action:'code',email,personalDataConsent:true}});
  await json(await requestCode(), 403);
  sql('UPDATE lottery_settings SET open=1 WHERE id=1;');
  const requested = await Promise.all([requestCode(), requestCode()]);
  assert.deepEqual(requested.map(r=>r.status).sort(), [200,429]);
  const received = await mailbox();
  assert.equal(received.length,1);
  const code = received[0].text.match(/код: (\d{6})/)[1];
  const verify = () => request(participantPath,{body:{action:'verify',email,code}});
  const verifications = await Promise.all([verify(), verify()]);
  assert.deepEqual(verifications.map(r=>r.status).sort(), [200,400]);
  const sessionHeader = verifications.find(r=>r.ok).headers.getSetCookie()[0];
  assert.match(sessionHeader,/HttpOnly; Secure; SameSite=Lax/);
  const cookie = sessionHeader.split(';',1)[0];
  const command = body => request(participantPath,{body,cookie});
  const profile = {action:'profile',first:'Тест',last:'Участник',agglomeration:'Москва',consent:true};
  const profiles = await Promise.all([command(profile),command(profile),command(profile)]);
  const tickets = (await json(profiles[0])).tickets;
  assert.equal(tickets.length,1);
  assert.equal(tickets[0].kind,'registration');
  for (const response of profiles.slice(1)) assert.deepEqual((await json(response)).tickets,tickets);
  const download = await request(participantPath+'?ticket='+tickets[0].id,{cookie});
  assert.equal(download.status,200);
  assert.match(download.headers.get('content-type'),/^image\/svg\+xml/);
  assert.ok((await download.text()).includes(tickets[0].number));
  assert.equal((await mailbox()).filter(m=>m.idempotencyKey?.startsWith('ticket-')).length,1);
  sql('UPDATE participants SET heartbeat=(extract(epoch FROM statement_timestamp())*1000)::bigint-33000;');
  await json(await command({action:'heartbeat'}));
  assert.equal(sql('SELECT seconds FROM participants;'),'30');
  await json(await command({action:'reward'}),400);

  const guestPage = crypto.randomUUID();
  const trial = await request(gamePath,{body:{action:'start',game:'pelsh',practiceSession:guestPage}});
  const guestCookie = trial.headers.getSetCookie()[0].split(';',1)[0];
  const {round:trialRound} = await json(trial);
  const trialChoice = trialRound.choices.find(choice=>choice.title===MELODIES[0].title);
  const guestWin = await json(await request(gamePath,{cookie:guestCookie,
    body:{action:'answer',practiceSession:guestPage,roundId:trialRound.id,answer:trialChoice.id}}));
  assert.equal(guestWin.round.solved,true);
  assert.equal(guestWin.profile,undefined);
  assert.equal(sql("SELECT count(*) FROM game_completions WHERE \"user\" LIKE 'guest:%';"),'0');

  const finished = await completeGames({sql,request,cookie,command,mailbox,json});

  const reset = authorization => request(adminPath,{body:{ticket:tickets[0].id,participant:finished.id},
    headers: authorization ? {Authorization:'Bearer participation-rehearsal-studio-key'} : {}});
  await json(await reset(false),401);
  sql(`INSERT INTO overlay_state(id,ticket,visible,updated) VALUES(1,${tickets[0].id},1,0);`);
  await json(await reset(true),409);
  sql('UPDATE overlay_state SET visible=0;');
  assert.equal((await json(await reset(true))).removedTickets,2);
  await json(await reset(true),409);
  await json(await request(participantPath,{cookie}),401);
  assert.equal(sql('SELECT count(*) FROM cancelled_tickets;'),'2');
  assert.equal(activeTickets(),'0');
});

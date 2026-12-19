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

  const page = crypto.randomUUID();
  const move = body => request(gamePath,{cookie,body:{...body,practiceSession:page}});
  const ageRounds = () => sql("UPDATE game_rounds SET created=0 WHERE \"user\" IN (SELECT id FROM participants);");
  for (const [index,question] of MELODIES.entries()) {
    const {round} = await json(await move({action:'start',game:'pelsh'}));
    assert.equal(round.cueNumber,index+1);
    const choice = round.choices.find(item=>item.title===question.title);
    const done = await json(await move({action:'answer',roundId:round.id,answer:choice.id}));
    assert.equal(done.round.solved,true);
    assert.equal(done.profile.gameProgress.pelsh.solved,index+1);
    assert.equal(done.profile.tickets.length,1);
  }
  assert.equal(activeTickets(),'0');
  await json(await command({action:'reward'}),400);

  let finalMove;
  for (let index=0; index<WORDS.length; index++) {
    if(index%10===0) ageRounds();
    const {round} = await json(await move({action:'start',game:'yak'}));
    const word = WORDS.find(item=>item.hint===round.hint);
    const letters = [...new Set([...word.answer].filter(letter=>/[А-Я]/.test(letter)))];
    for (const [position,letter] of letters.entries()) {
      const body = {action:'letter',roundId:round.id,letter};
      if (index===WORDS.length-1 && position===letters.length-1) finalMove = body;
      else {
        const progress = await json(await move(body));
        assert.equal(progress.profile.tickets.length,1);
      }
    }
  }
  assert.ok(finalMove);
  assert.equal(activeTickets(),'0');
  const prior = sql("SELECT count(*) FROM game_completions WHERE game='yak';");
  assert.equal(Number(prior),WORDS.length-1);

  // A controlled failure in the last statement of the award must also roll back the completed round.
  sql(`
    CREATE FUNCTION reject_participation_test_award() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.kind='activity' THEN RAISE EXCEPTION 'fixture_award_failure'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER reject_participation_test_award BEFORE INSERT ON tickets
      FOR EACH ROW EXECUTE FUNCTION reject_participation_test_award();
  `);
  try {
    assert.equal((await move(finalMove)).status,503);
    assert.equal(activeTickets(),'0');
    assert.equal(sql("SELECT count(*) FROM game_completions WHERE game='yak';"),prior);
    assert.equal((await json(await move({action:'resume',roundId:finalMove.roundId}))).round.solved,false);
  } finally {
    sql('DROP TRIGGER reject_participation_test_award ON tickets; DROP FUNCTION reject_participation_test_award();');
  }
  const replays = await Promise.all(Array.from({length:8},()=>move(finalMove)));
  const settled = await Promise.all(replays.map(response=>json(response)));
  for (const answer of settled) {
    assert.equal(answer.round.solved,true);
    assert.equal(answer.profile.tickets.length,2);
    assert.equal(answer.profile.tickets[1].kind,'activity');
    assert.equal(answer.profile.gameProgress.yak.solved,WORDS.length);
  }
  assert.equal(new Set(settled.map(value=>value.profile.tickets[1].id)).size,1);
  assert.equal(activeTickets(),'1');
  assert.deepEqual((await json(await command({action:'reward'}))).tickets,settled[0].profile.tickets);
  assert.equal(sql("SELECT count(*) FROM ticket_mail WHERE state='sent';"),'2');
  assert.equal((await mailbox()).filter(m=>m.idempotencyKey?.startsWith('ticket-')).length,2);

  const reset = authorization => request(adminPath,{body:{ticket:tickets[0].id,participant:settled[0].profile.id},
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

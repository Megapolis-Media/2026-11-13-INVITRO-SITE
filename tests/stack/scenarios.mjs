import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { Writable } from 'node:stream';
import { writeResponseBody } from '../../services/shared/response-body.mjs';
import { randomUUID } from 'node:crypto';
import { completeGames } from '../participation/complete.mjs';
import { prizeMatches } from '../../lib/event/drawn-ticket.ts';
import { facecastPlayerUrl } from '../../lib/event/facecast.ts';
import { homeLayoutPhase } from '../../lib/event/config.ts';
const docker = process.env.INVITRO_TEST_STACK === 'compose';

test('HTTP response body errors are reported to the request handler', async () => {
  const chunks = [];
  const response = () => new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  const isolated = new TransformStream();
  const writer = isolated.writable.getWriter();
  const pending = assert.rejects(writeResponseBody(isolated.readable, response()), { name: 'TimeoutError' });
  await writer.write(new Uint8Array([97]));
  await writer.abort(new DOMException('Fixture timeout', 'TimeoutError'));
  await pending;
  await writeResponseBody(new Response('next').body, response());
  assert.deepEqual(chunks, ['a', 'next']);
});

test('the live show keeps the before-show landing page', () => {
  assert.equal(homeLayoutPhase('before'),'before');
  assert.equal(homeLayoutPhase('live'),'before');
  assert.equal(homeLayoutPhase('after'),'after');
});

test('only FaceCast player links are embedded in the television', () => {
  const player = 'https://facecast.net/w/demo-42?autoplay=0';
  assert.equal(facecastPlayerUrl(player),player);
  for (const url of [
    '',
    'https://video.example.invalid/show.m3u8',
    'https://video.example.invalid/show.mp4',
    'https://facecast.net/ru/support/',
    'https://facecast.net.evil.example/w/demo',
    'https://facecast.net@evil.example/w/demo',
    'https://operator@facecast.net/w/demo',
    'https://facecast.net:8443/w/demo',
    'http://facecast.net/w/demo',
  ]) {
    assert.equal(facecastPlayerUrl(url),null,url);
  }
});

test('podium uses the exact ticket and keeps suffix prizes exclusive', () => {
  const rows = ['4-876','4-867','3-867','4-767','2-117','4-687','4-678']
    .map(number => ({ number, name: 'Участник', agglomeration: 'Тест' }));
  const { main, two, one } = prizeMatches('04–867', rows);
  assert.deepEqual(main, { ...rows[1], id: 3868 });
  assert.deepEqual(two, [rows[2],rows[3]]);
  assert.deepEqual(one, [rows[4],rows[5]]);
  assert.deepEqual(prizeMatches('4867',rows.filter(r => r.number !== '4-867')), {main:null,two,one});
});

test('one public HTTP endpoint, static site and all eight isolated services', {timeout:180000}, async t => {
  const { startStack } = await import(docker ? './docker.mjs' : './start.mjs');
  const { origin, studio, auto, sql, mailbox, metrics, stop, scrape, bundle } = await startStack(t);
  const request = (path, {body, cookie, headers, method} = {}) => fetch(origin + path, {
    method:method ?? (body === undefined ? 'GET' : 'POST'),
    headers:{Origin:origin,...(cookie && {Cookie:cookie}),
      ...(body !== undefined && !(body instanceof FormData) && {'Content-Type':'application/json'}),...headers},
    body:body === undefined || body instanceof FormData ? body : JSON.stringify(body),
    signal:AbortSignal.timeout(45000),
  });
  const json = async (res,status = 200) => {
    assert.equal(res.status,status,new URL(res.url).pathname);
    return res.json();
  };
  const editor = (path,body) => request(path,{body,headers:{Authorization:'Bearer '+studio}});
  const web = bundle ?? await readFile('services/web/dist/server.mjs','utf8');
  assert.doesNotMatch(web,/from ["'](pg|nodemailer|cloudflare:workers)|INVITRO_SUPPORT_API_KEY|SMTP_PASSWORD|lib\/games\//);
  for (const path of ['/','/admin','/admin/guide','/studio','/overlay','/kv-editor','/kv-editor/frame']) {
    const page = await request(path);
    assert.equal(page.status,200,path);
    const html = await page.text();
    assert.match(html,/<html lang="ru" id="telecenter">/);
    const links = [...html.matchAll(/(?:href|src)="(\/[^"]+)"/g)].map(m=>m[1]).filter(h=>h.startsWith('/assets/'));
    assert.ok(links.some(link=>link.endsWith('.js')) && links.some(link=>link.endsWith('.css')));
    for (const link of links) assert.equal((await request(link,{method:'HEAD'})).status,200,link);
  }
  const clip = await request('/media/radio-kv-loop.mp4',{headers:{Range:'bytes=0-63'}});
  assert.equal(clip.status,206);
  assert.equal((await clip.arrayBuffer()).byteLength,64);
  for (const path of ['/internal/v1/draw','/server.mjs','/v1/chat','/send','/api/unknown']) {
    assert.equal((await request(path)).status,404);
  }
  for (const path of ['/api/event','/api/lottery/stats','/api/metrika','/api/games']) await json(await request(path));
  assert.equal((await request('/api/studio')).status,403);
  assert.equal((await request('/api/admin')).status,401);
  assert.equal((await request('/api/admin',{body:{},headers:{Origin:'https://other.invalid'}})).status,403);
  assert.equal((await request('/api/admin',{body:{padding:'a'.repeat(70000)}})).status,413);
  assert.equal((await request('/metrics')).status,401);
  assert.equal((await json(await editor('/api/admin',{action:'settings',groups:13,open:true}))).config.open,1);
  const email = 'web@example.invalid';
  const account = '/api/participant';
  await json(await request(account,{body:{action:'code',email,personalDataConsent:true}}));
  const code = (await mailbox())[0].text.match(/код: (\d{6})/)[1];
  const verified = await request(account,{body:{action:'verify',email,code}});
  await json(verified);
  const cookie = verified.headers.getSetCookie()[0].split(';')[0];
  const command = body => request(account,{body,cookie});
  const registered = await json(await command({action:'profile',first:'Тест',last:'Участник',agglomeration:'Москва',consent:true}));
  assert.equal(registered.tickets.length,1);
  const profile = await completeGames({sql,request,cookie,command,mailbox,json});
  assert.equal(profile.agglomeration,'Москва');
  const winner = profile.tickets[1];
  assert.equal((await json(await editor('/api/control?ticket='+winner.number))).id,winner.id);
  const round = await json(await editor('/api/control?round='+winner.number));
  assert.equal(prizeMatches(winner.number,round.matches).main?.id,winner.id);
  const exportPath = '/api/control/export?round=' + winner.number;
  assert.equal((await request(exportPath,{cookie})).status,401);
  const exported = await json(await editor(exportPath));
  assert.deepEqual(exported.rows.map(row=>row.number),round.matches.map(row=>row.number));
  assert.ok(exported.rows.every(row=>row.email===email));
  assert.ok(round.matches.every(row=>!('email' in row)));
  await json(await editor('/api/control',{action:'overlay',ticket:winner.id,visible:true}));
  const link = new URL((await json(await editor('/api/control',{action:'overlayLink'}))).url);
  assert.equal(link.origin,origin);
  assert.equal((await json(await request('/api/overlay'+link.search))).number,winner.number);
  assert.equal((await request('/api/overlay')).status,401);
  await json(await editor('/api/admin/metrika'));
  await json(await editor('/api/control/export'));
  // public-read caches the snapshot for up to five seconds.
  let current;
  const deadline = Date.now()+6000;
  do {
    current = await json(await request('/api/lottery/stats'));
    if (current.registeredTickets === 2) break;
    await new Promise(resolve => setTimeout(resolve,200));
  } while (Date.now() < deadline);
  assert.equal(current.registeredTickets,2);
  assert.equal(current.registeredParticipants,1);

  const support = await json(await request('/support-api/session',{cookie}));
  assert.equal(support.visitor.kind,'account');
  assert.equal((await request('/support-api/tickets')).status,401);
  const form = (data) => {
    const body = new FormData();
    for (const [k,v] of Object.entries(data)) body.set(k,v);
    return body;
  };
  const greet = data => request('/api/messages',{cookie,body:form({
    kind:'greeting',recipient:'Коллеги',body:'С праздником!',consent:'true',id:randomUUID(),...data,
  })});
  const file = new File([Buffer.from('89504e470d0a1a0a','hex')],'test.png',{type:'image/png'});
  await json(await greet({}));
  await json(await greet({file}));
  const card = await json(await greet({kind:'postcard',email:'other@example.invalid',template:'snow-mail'}));
  assert.equal(card.delivery,'sent');
  const data = await json(await editor('/api/studio'));
  assert.equal(data.posts.length,3);
  assert.equal(data.files.length,1);
  const id = data.files[0].id;
  assert.equal((await editor('/api/studio?media='+id)).status,200);
  assert.equal((await request(account+'?media='+id,{cookie})).status,200);
  assert.equal((await request(account+'?media='+id)).status,401);
  const uploaded = await json(await editor('/api/control/upload',form({file})));
  assert.equal((await request(uploaded.url,{headers:{Range:'bytes=0-1'}})).status,206);
  const dj = section => request('/api/autodj/v1/inbox?section='+section,{headers:{Authorization:'Bearer '+auto}});
  for (let i=0;i<12;i++) assert.equal((await dj(i%2 ? 'orders':'greetings')).status,200);
  assert.equal((await dj('orders')).status,429);
  assert.equal((await request('/api/admin',{headers:{Authorization:'Bearer '+auto}})).status,401);
  const report = await request('/metrics',{headers:{Authorization:'Bearer '+metrics}});
  assert.equal(report.status,200);
  const text = await report.text();
  assert.ok(text.includes('route="/api/games"') && !text.includes(email) && !text.includes(id));
  if (process.env.INVITRO_TEST_BROWSER === '1') {
    const { browserCheck } = await import('./browser.mjs');
    await browserCheck(origin,studio,t);
  }
  assert.match(text,/invitro_ready\{service="web"\} 1/);
  const names = ['mail','public-read','identity','participation','broadcast','event','media','support'];
  for (const [index,name] of names.entries()) {
    assert.equal((await scrape(name,8090+index,false))[0],name==="mail" ? 404 : 401,name);
    const [status,body] = await scrape(name,8090+index,true);
    assert.equal(status,200,name);
    assert.ok(body.includes('invitro_ready{service="'+name+'"} 1'),name);
    if (docker) assert.ok(body.includes('invitro_container_memory_bytes{'),name);
    assert.ok(body.includes('invitro_http_request_duration_seconds_bucket{'),name);
    assert.ok(!body.includes(email) && !body.includes(id) && !body.includes(metrics));
    if (name==='participation') assert.match(body,/invitro_tickets\{service="participation"\} 2/);
    if (name==='broadcast') assert.match(body,/operation="postcard_mail",outcome="accepted"\} 1/);
  }
  // Permanent bounces stay visible but neither age the queue nor resend.
  const ticketId = Number(winner.id);
  assert.ok(Number.isInteger(ticketId));
  sql("UPDATE broadcast_posts SET delivery='undelivered' WHERE kind='postcard';"+
    "UPDATE ticket_mail SET state='undelivered',attempted=1 WHERE ticket="+ticketId);
  const failedCards=await json(await editor('/api/studio?section=postcards&filter=undelivered'));
  assert.equal(failedCards.total,1);
  assert.equal((await json(await editor('/api/studio',{id:failedCards.rows[0].id}))).delivery,'undelivered');
  await json(await editor('/api/admin',{action:'retryMail'}));
  assert.equal((await json(await command({action:'emailTicket',id:ticketId}))).delivery,'undelivered');
  assert.equal(sql("SELECT count(*) FROM ticket_mail WHERE state='undelivered'"),'1');
  for(const [name,port,kind] of [['participation',8093,'ticket'],['broadcast',8094,'postcard']]) {
    const [,body]=await scrape(name,port,true);
    assert.ok(body.includes('invitro_'+kind+'_undelivered{service="'+name+'"} 1'));
    assert.ok(body.includes('invitro_'+kind+'_oldest_seconds{service="'+name+'"} 0'));
  }
  await stop(8090);
  const delayed = await json(await greet({kind:'postcard',email:'offline@example.invalid',template:'snow-mail'}));
  assert.equal(delayed.delivery,'queued');
  assert.equal(sql("SELECT count(*) FROM broadcast_posts WHERE delivery='queued' AND state='saved'"),'1');
  const [,failure] = await scrape('broadcast',8094,true);
  assert.match(failure,/operation="postcard_mail",outcome="failed"\} 1/);
  assert.match(failure,/invitro_postcard_backlog\{service="broadcast"\} 1/);
  await stop(8097);
  assert.equal((await request('/support-api/session',{cookie})).status,503);
  assert.equal((await command({action:'heartbeat'})).status,200);
  await stop(8093);
  assert.equal((await request(account,{cookie})).status,503);
  assert.equal((await editor('/api/control?ticket='+winner.number)).status,503);
  assert.equal((await request('/')).status,200);
  assert.equal((await request('/api/event')).status,200);
  assert.equal((await editor('/api/studio')).status,200);
  assert.equal((await greet({})).status,200);
  assert.equal(sql('SELECT count(*) FROM tickets'),'2');
  const fingerprint = await readFile('deploy/release/verify.sql','utf8');
  const before = sql(fingerprint);
  assert.match(before,/tickets\|2\|[0-9a-f]{64}/);
  sql("UPDATE participants SET first='changed'");
  assert.notEqual(sql(fingerprint),before);
});

import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { migrationPool, transfer, withLocalBucket } from '../../services/media/migrate.mjs';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildService } from '../../services/shared/build.mjs';
import { randomToken, temporaryDatabase } from '../services/local-postgres.mjs';

const origin = 'https://invitro.test';
const cookie = 'invitro_session=' + randomToken();
const other = 'invitro_session=' + randomToken();
const digest = value => createHash('sha256').update(value.split('=')[1]).digest('hex');
const studioKey = randomToken();
const studio = { Authorization: 'Bearer ' + studioKey };
const actor = { Cookie: cookie };
const stranger = { Cookie: other };
const png = Buffer.from('89504e470d0a1a0a','hex');
const file = new File([png, randomBytes(513)], 'photo.png', { type:'image/png' });

test('private media, Range, atomic attachments and concurrent quotas on PostgreSQL', async t => {
  const { sql, login, start } = await temporaryDatabase(t);
  for (const name of ['identity', 'participation', 'media', 'media']) {
    sql(await readFile('deploy/microservices/' + name + '.sql', 'utf8'));
  }
  sql(`INSERT INTO participants(id,email,first,last,position,created) VALUES
    ('one','actor@example.invalid','Первый','Участник','Тест',0),
    ('two','second@example.invalid','Второй','Участник','Тест',0);
    INSERT INTO sessions(hash,"user",expires) VALUES
    ('${digest(cookie)}','one',${Date.now()+600000}),
    ('${digest(other)}','two',${Date.now()+600000});`);
  const identityToken = randomToken(), participationToken = randomToken(), mediaToken = randomToken();
  const identity = await start('services/identity/server.mjs', 8092, {
    INVITRO_IDENTITY_TOKEN: identityToken, INVITRO_IDENTITY_DB_URL: login('invitro_identity_reader'),
  });
  const entry = name => new URL('../../services/' + name + '/server.mjs', import.meta.url);
  await buildService(entry('participation'));
  const participation = await start('services/participation/dist/server.mjs', 8093, {
    INVITRO_PUBLIC_ORIGIN: origin, INVITRO_PARTICIPATION_TOKEN: participationToken,
    INVITRO_PARTICIPATION_DB_URL: login('invitro_participation'), MAIL_OTP_SECRET: randomToken(),
    MAIL_SERVICE_URL: 'http://127.0.0.1:1', MAIL_SERVICE_TOKEN: randomToken(),
  });
  await buildService(entry('media'));
  const mediaDb = login('invitro_media');
  const media = await start('services/media/dist/server.mjs', 8096, {
    INVITRO_PUBLIC_ORIGIN: origin, INVITRO_MEDIA_TOKEN: mediaToken, STUDIO_ACCESS_TOKEN: studioKey,
    INVITRO_MEDIA_DB_URL: mediaDb, INVITRO_IDENTITY_SERVICE_TOKEN: identityToken,
    INVITRO_IDENTITY_SERVICE_URL: identity,
  });
  await buildService(new URL('./gateway.mjs', import.meta.url), resolve('work/media-gateway.mjs'), entry('media'));
  const api = await import('../../work/media-gateway.mjs');
  Object.assign(api.env, {
    STUDIO_ACCESS_TOKEN: studioKey, INVITRO_MEDIA_URL: media, INVITRO_MEDIA_TOKEN: mediaToken,
    INVITRO_PARTICIPATION_URL: participation, INVITRO_PARTICIPATION_TOKEN: participationToken,
  });
  assert.equal(sql(`SELECT has_table_privilege('test_invitro_media','sessions','SELECT'),
    has_table_privilege('test_invitro_media','participants','SELECT'),
    has_table_privilege('test_invitro_media','tickets','UPDATE'),
    has_table_privilege('test_invitro_media','broadcast_posts','INSERT'),
    has_table_privilege('test_invitro_participation','invitro_media.chunks','SELECT')`),'f|f|f|f|f');
  const form = (data = {}) => {
    const body = new FormData();
    for (const [k,v] of Object.entries({ file, consent:'true', ...data })) body.set(k,v);
    return body;
  };
  const call = (handler, path, headers, body) => handler(new Request(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Origin:origin, ...headers },
    body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
  }));
  const post = (values, headers = actor) => call(api.participant,'/api/participant',headers,form(values));
  const read = (id, headers = actor) => call(api.read,'/api/participant?media='+id,headers);
  const review = (id, headers = studio) => call(api.studio,'/api/studio?media='+id,headers);
  const remove = (id, headers = actor) => call(api.participant,'/api/participant',headers,{action:'deleteMedia',id});
  const send = (id, headers = actor) => call(api.message,'/api/messages',headers,
    form({id, kind:'greeting', recipient:'Коллеги', name:'Чужое имя'}));
  const editor = (file, headers = studio) => call(api.upload,'/api/control/upload',headers,form({file}));
  const event = (url, range) => api.event(new Request(origin + url, { headers:range ? { Range:range } : {} }),
    { params:Promise.resolve({id:url.split('/').pop()}) });
  const json = async response => {
    const data = await response.json();
    assert.equal(response.status,200,JSON.stringify(data));
    return data;
  };
  assert.equal((await fetch(media + '/participant')).status,401);
  assert.equal((await post({},{})).status,401);
  assert.equal((await post({consent:'false'})).status,400);
  assert.equal((await post({file:new File(['not an image'],'x.png',{type:'image/png'})})).status,400);
  assert.equal((await post({}, {...actor,Origin:'https://other.invalid'})).status,403);
  assert.equal((await editor(file,actor)).status,401);
  assert.equal((await post({file:new File([png,new Uint8Array(26*1024**2)],'large.png',{type:'image/png'})})).status,413);
  const { id } = await json(await post({kind:'photo'}));
  assert.equal((await read(id,stranger)).status,404);
  assert.equal((await review(id,actor)).status,403);
  assert.equal((await review(id)).status,200);
  assert.deepEqual(await (await read(id)).arrayBuffer(),await file.arrayBuffer());
  sql("UPDATE media SET consent=0");
  assert.equal((await review(id)).status,404);
  assert.deepEqual((await json(await remove(id,stranger))).media,[]);
  assert.equal((await read(id)).status,200);
  assert.deepEqual((await json(await remove(id))).media,[]);
  assert.equal((await read(id)).status,404);
  assert.equal(sql('SELECT count(*) FROM invitro_media.chunks'),'0');
  assert.equal(sql('SELECT count(*) FROM media_upload_usage'),'0');

  const video = Buffer.concat([Buffer.from('0000001866747970','hex'),randomBytes(530000)]);
  const { url } = await json(await editor(new File([video],'event.mp4',{type:'video/mp4'})));
  for (const [range,begin,end] of [[null,0,video.length],['bytes=262140-262149',262140,262150],
    ['bytes=-10',video.length-10,video.length],['bytes=520000-',520000,video.length]]) {
    const result = await event(url,range);
    assert.equal(result.status,range ? 206 : 200);
    if (range) assert.equal(result.headers.get('content-range'),`bytes ${begin}-${end-1}/${video.length}`);
    assert.equal(result.headers.get('x-content-type-options'),'nosniff');
    assert.equal(result.headers.get('content-type'),'video/mp4');
    assert.equal(Buffer.from(await result.arrayBuffer()).equals(video.subarray(begin,end)),true);
  }
  assert.equal((await event(url,'bytes=999999-')).status,416);
  assert.equal((await event(url,'bytes=1-2,3-4')).status,416);
  assert.equal((await event('/api/event/media/'+randomUUID())).status,404);
  const key = randomUUID();
  assert.equal((await send(key,{})).status,401);
  const replies = await Promise.all([send(key),send(key)]);
  for (const reply of replies) assert.deepEqual(await json(reply),{saved:true,id:key,delivery:'editor'});
  assert.equal((await send(key,stranger)).status,409);
  assert.equal(sql("SELECT sender_name,state FROM broadcast_posts"),'Первый Участник|saved');
  assert.equal(sql('SELECT count(*) FROM media'),'1');
  assert.equal(sql('SELECT count(*) FROM invitro_media.objects'),'2');

  const quota = async (size, owner, expected) => {
    sql(`INSERT INTO media_upload_usage VALUES('usage',${size},${owner})`);
    assert.equal((await send(randomUUID())).status,expected);
    assert.equal(sql('SELECT count(*) FROM broadcast_posts'),'1');
    assert.equal(sql('SELECT count(*) FROM invitro_media.objects'),'2');
    sql("DELETE FROM media_upload_usage WHERE object_key='usage'");
  };
  await quota(5*1024**3,'NULL',507);
  await quota(3*1024**3,"'two'",507);
  await quota(100*1024**2,"'one'",507);
  for (let i=0;i<4;i++) await json(await send(randomUUID()));
  assert.equal((await send(randomUUID())).status,429);
  sql(`INSERT INTO media SELECT 'item'||i,'one','private'||i,'name','audio/webm','intro',1,1,1 FROM generate_series(1,14) i`);
  assert.equal((await fetch(media + '/readyz')).status,503,'missing legacy objects must block switching');
  const uploads = await Promise.all([post(),post()]);
  assert.deepEqual(uploads.map(r => r.status).sort(),[200,400]);
  assert.equal(sql('SELECT count(*) FROM media'),'20');
  assert.equal(sql('SELECT count(*) FROM invitro_media.objects'),'7');
  assert.equal(sql('SELECT count(*) FROM media_upload_usage'),'7');
  assert.equal(sql('SELECT count(*) FROM tickets'),'0');
  sql("DELETE FROM media WHERE key LIKE 'private%'");
  assert.equal((await fetch(media + '/readyz')).status,204);
  const usage = sql("SELECT sum(size),pg_total_relation_size('invitro_media.chunks') FROM invitro_media.objects");
  t.diagnostic('payload and chunk relation bytes ' + usage);
  api.env.INVITRO_MEDIA_TOKEN = randomToken();
  assert.equal((await post()).status,503);
  assert.equal((await event(url)).status,503);
});

test('offline R2 import, verification failure rollback and reverse export', async t => {
  let pool;
  t.after(async () => pool?.end());
  const { sql, login } = await temporaryDatabase(t);
  sql(await readFile('deploy/microservices/media.sql', 'utf8'));
  pool = migrationPool(login('invitro_media'));
  const dir = await mkdtemp(resolve('work','media-snapshot-'));
  t.after(() => rm(dir,{recursive:true}));
  const key = 'participants/one/' + randomUUID();
  const event = 'event/' + randomUUID();
  const image = Buffer.concat([png,randomBytes(300000)]);
  const size = image.length;
  sql(`INSERT INTO media VALUES ('old','one','${key}','photo.png','image/png','photo',${size},1,1);
       INSERT INTO media_upload_usage VALUES ('',${size},NULL), ('${key}',${size},'one');`);
  await withLocalBucket(dir + '/snapshot', async bucket => {
    for (const name of [key,event]) await bucket.put(name, image, { httpMetadata:{ contentType:'image/png' } });
  });
  await withLocalBucket(dir + '/snapshot', async bucket => {
    await assert.rejects(transfer(pool,bucket,'import',1,size),/inventory mismatch/);
    sql("UPDATE media_upload_usage SET bytes=1 WHERE owner='one'");
    await assert.rejects(transfer(pool,bucket,'import',2,2*size),/Quota mismatch/);
    assert.equal(sql('SELECT count(*) FROM invitro_media.objects'),'0');
    sql(`UPDATE media_upload_usage SET bytes=${size} WHERE owner='one'`);
    assert.deepEqual(await transfer(pool,bucket,'import',2,2*size),{count:2,bytes:2*size});
    await assert.rejects(transfer(pool,bucket,'import',2,2*size),/Destination must be empty/);
    assert.equal(sql('SELECT sum(bytes) FROM media_upload_usage'),String(2*size));
  });
  await withLocalBucket(dir + '/restored', async bucket => {
    await transfer(pool,bucket,'export',2,2*size);
    for (const name of [key,event]) assert.ok(image.equals(Buffer.from(await (await bucket.get(name)).arrayBuffer())));
  });
});

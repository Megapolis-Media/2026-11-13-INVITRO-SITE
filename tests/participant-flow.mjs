/** Tests the real route handlers with SQLite and an in-memory R2/mail transport.
 * No production bindings, external messages, credentials or test accounts are used. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'invitro-tests-')),sql=new DatabaseSync(':memory:');
for(const name of (await fs.readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort())sql.exec(await fs.readFile('drizzle/'+name,'utf8'));
function prepare(query){let args=[];const q={bind(...v){args=v;return q},async first(){return sql.prepare(query).get(...args)||null},async all(){return{results:sql.prepare(query).all(...args)}},async run(){const result=sql.prepare(query).run(...args);return {...result,meta:{changes:result.changes}}}};return q}
const objects=new Map();const bindings={DB:{prepare,async batch(list){sql.exec('BEGIN');try{const v=await Promise.all(list.map(q=>q.run()));sql.exec('COMMIT');return v}catch(e){sql.exec('ROLLBACK');throw e}}},MEDIA:{async put(key,data){objects.set(key,await new Response(data).arrayBuffer())},async get(key){return objects.has(key)?{body:objects.get(key)}:null},async delete(key){objects.delete(key)},async list(){return{truncated:false,objects:[...objects].map(([key,data])=>({key,size:data.byteLength}))}}}};
globalThis.__testEnv=bindings;
const compile=(src)=>ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
// The real application modules run together; only platform bindings and bundled assets are local fixtures.
const entries = {
 'lib/participant/forward-media':'media-forward',
 'lib/participant/media':'participant-media','lib/event/studio-authorization':'studio-auth','lib/participant/server':'server','lib/participant/agglomerations':'regions','lib/participant/ticket-mail':'mail',
 'lib/mail/transport':'transport','lib/mail/templates':'templates','lib/mail/postcard':'postcard','lib/support/cookie':'support-cookie','app/api/admin/route':'admin',
 'app/api/control/reset-registration/route':'reset-registration','app/api/control/export/route':'registry','app/api/control/route':'control','lib/event/server':'event-server','lib/event/config':'event-config','lib/event/drawn-ticket':'drawn-ticket',
 'app/api/participant/route':'route','app/api/games/route':'games','lib/games/catalog':'bank',
 'lib/event/forward':'event-forward','lib/event/draw':'event-draw','lib/participant/draw':'ticket-draw',
 'lib/participant/forward':'participation-forward','lib/participant/service-contract':'participation-contract',
 'lib/participant/context':'participant-context',
 'lib/participant/session-profile':'session-profile','lib/observability.mjs':'observability',
 'lib/games/types':'game-types','lib/games/words':'words','lib/games/melodies':'melodies','lib/broadcast/catalog':'catalog',
 'lib/broadcast/forward':'broadcast-forward','lib/broadcast/submit':'broadcast-submit','lib/broadcast/legacy':'broadcast-legacy',
 'lib/broadcast/inbox':'inbox','app/api/studio/inbox':'studio-inbox',
 'lib/broadcast/server':'broadcast-server','app/api/messages/route':'messages','app/api/studio/route':'studio',
 'lib/ticket-standalone':'ticket','lib/ticket-art':'art'
};
for(const [source,target] of Object.entries(entries)){
 let js=compile(await fs.readFile(source.endsWith('.mjs')?source:source+'.ts','utf8'));
 js=js.replace("import('nodemailer')", "import('./smtp.mjs')");
 js=js.replace(/from (['"])([^'"]+)\1/g,(match,quote,id)=>{
  if(id==='cloudflare:workers')return "from './env.mjs'";
  if(id==='virtual:invitro-typography')return "from './font.mjs'";
  if(id.endsWith('brand-invitro-ru.svg?inline'))return "from './brand-wordmark.mjs'";
  if(id.startsWith('../assets/postcards/'))return "from './"+path.basename(id,'?inline')+".mjs'";
  if(id.endsWith('?inline'))return "from './image.mjs'";
  const local=id.startsWith('@/')?id.slice(2):path.posix.join(path.posix.dirname(source),id);
  return entries[local]?"from './"+entries[local]+".mjs'":match;
 });
 await fs.writeFile(path.join(dir,target+'.mjs'),js);
}
await fs.writeFile(path.join(dir,'env.mjs'),'export const env=globalThis.__testEnv;');
await fs.writeFile(path.join(dir,'font.mjs'),"export const ticketFontCSS='';");
await fs.writeFile(path.join(dir,'smtp.mjs'), `export default {createTransport(options) {
 return {sendMail(message) {return globalThis.__testSmtp(options,message)}, close() {}};
}};`);
const brandWordmark='data:image/svg+xml;base64,'+(await fs.readFile('lib/assets/brand-invitro-ru.svg')).toString('base64');
await fs.writeFile(path.join(dir,'brand-wordmark.mjs'),`export default ${JSON.stringify(brandWordmark)};`);
await fs.writeFile(path.join(dir,'image.mjs'),"export default 'data:image/jpeg;base64,';");
for(const name of await fs.readdir('lib/assets/postcards')){
 const jpeg=await fs.readFile('lib/assets/postcards/'+name,'base64');
 await fs.writeFile(path.join(dir,name+'.mjs'),`export default 'data:image/jpeg;base64,${jpeg}';`);
}
const games=await import(pathToFileURL(path.join(dir, 'games.mjs')).href);
const {hasCompletedBothGames}=await import(pathToFileURL(path.join(dir, 'game-types.mjs')).href);
const {playable}=await import(pathToFileURL(path.join(dir, 'bank.mjs')).href);
const messagesRoute=await import(pathToFileURL(path.join(dir, 'messages.mjs')).href),studioRoute=await import(pathToFileURL(path.join(dir, 'studio.mjs')).href);
const {POST,GET}=await import(pathToFileURL(path.join(dir, 'route.mjs')).href);let session='',lastCode='',clock=Date.now();const actualNow=Date.now,actualFetch=globalThis.fetch;Date.now=()=>clock;globalThis.fetch=async(url,init)=>{assert.equal(url,'https://api.resend.com/emails');const code=JSON.parse(init.body).text.match(/код: (\d{6})/);if(code)lastCode=code[1];return new Response('{}',{status:200})};
async function call(action,data={},cookie=session,origin='https://test.invalid'){const r=await POST(new Request('https://test.invalid/api/participant',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie,'cf-connecting-ip':'test'},body:JSON.stringify({action,...data})}));return{status:r.status,value:await r.json(),cookie:r.headers.get('set-cookie')}}
try{
 const mailFetch=globalThis.fetch;
 const serviceToken='a'.repeat(64), serviceCalls=[];
 try{
  Object.assign(bindings,{INVITRO_PARTICIPATION_URL:'http://participation:8093',INVITRO_PARTICIPATION_TOKEN:serviceToken});
  globalThis.fetch=async(url,init)=>{
   serviceCalls.push({url:String(url),headers:new Headers(init.headers),body:init.body});
   const headers=new Headers();
   headers.append('Set-Cookie','invitro_session=; Path=/');
   headers.append('Set-Cookie','support_session=; Path=/');
   return Response.json({ok:true},{headers});
  };
  const logout=new Request('https://test.invalid/api/participant',{method:'POST',
   headers:{Origin:'https://test.invalid',Cookie:'invitro_session=fixture',Authorization:'Bearer browser-value'},
   body:'{"action":"logout"}'});
  const forwarded=await POST(logout);
  assert.deepEqual(forwarded.headers.getSetCookie(),['invitro_session=; Path=/','support_session=; Path=/']);
  assert.equal(serviceCalls[0].url,'http://participation:8093/api/participant');
  assert.equal(serviceCalls[0].headers.get('Cookie'),'invitro_session=fixture');
  assert.equal(serviceCalls[0].headers.get('X-Invitro-Service-Token'),serviceToken);
  assert.equal(serviceCalls[0].headers.has('Authorization'),false);
  assert.deepEqual(JSON.parse(serviceCalls[0].body),{action:'logout'});
  assert.equal((await GET(new Request('https://test.invalid/api/participant?media=fixture'))).status,401);
  assert.equal(serviceCalls.length,1,'Participant media stays in the web runtime');
  await games.GET(new Request('https://test.invalid/api/games'));
  assert.equal(serviceCalls[1].url,'http://participation:8093/api/games');
  globalThis.fetch=async()=>{throw new Error('participation offline')};
  const unavailable=await call('profile',{first:'Тест',last:'Участник',agglomeration:'Москва',consent:true});
  assert.equal(unavailable.status,503,'An unavailable service must not fall through to the local handler');
 }finally{
  delete bindings.INVITRO_PARTICIPATION_URL;
  delete bindings.INVITRO_PARTICIPATION_TOKEN;
  globalThis.fetch=mailFetch;
 }
 assert.equal((await call('code',{personalDataConsent:true,email:'person@personal.test'})).status,403,'Closed registration is explicit');
 sql.exec('INSERT INTO lottery_settings VALUES(1,1,13,0)');
 assert.equal((await call('code',{personalDataConsent:true,email:'person@personal.test'})).status,503,'Mail and an OTP secret are required');
 Object.assign(bindings,{RESEND_API_KEY:'test-only-transport',MAIL_FROM:'test@company.test'});
 for(const consent of [undefined,false,'true']) {
  assert.equal((await call('code',{email:'person@personal.test',personalDataConsent:consent})).status,400);
  assert.equal(lastCode,'','A request without explicit consent must not send a code');
 }
 assert.equal((await call('code',{personalDataConsent:true,email:'not-an-email'})).status,400,'Malformed addresses are rejected');
 assert.equal((await call('code',{personalDataConsent:true,email:'person@personal.test'},'','https://evil.invalid')).status,403,'CSRF origin');
 assert.equal((await call('code',{personalDataConsent:true,email:'person@personal.test'})).status,200,'Personal addresses are accepted without a domain list');
 clock+=59000;
 const pending=await call('code',{personalDataConsent:true,email:'person@personal.test'});
 assert.equal(pending.status,429,'Resend throttle');
 assert.equal(pending.value.reason,'code_pending');
 assert.equal(pending.value.retryAfter,1);
 clock+=1000;
 assert.equal((await call('code',{personalDataConsent:true,email:'person@personal.test'})).value.sent,true,'Can resend exactly at the end of the cooldown');
 assert.equal((await call('verify',{email:'person@personal.test',code:'xxxxxx'})).status,400);
 clock+=61000;await call('code',{personalDataConsent:true,email:'locked@company.test'});const lockedCode=lastCode;for(let i=0;i<5;i++)await call('verify',{email:'locked@company.test',code:lockedCode==='111111'?'222222':'111111'});assert.equal((await call('verify',{email:'locked@company.test',code:lockedCode})).status,400,'OTP locks after five failures');
 clock+=61000;await call('code',{personalDataConsent:true,email:'expired@company.test'});const expiredCode=lastCode;clock+=600001;assert.equal((await call('verify',{email:'expired@company.test',code:expiredCode})).status,400,'Expired code cannot sign in');
 await call('code',{personalDataConsent:true,email:'person@personal.test'});
 const verified=await call('verify',{email:'person@personal.test',code:lastCode});assert.equal(verified.status,200);session=verified.cookie.split(';')[0];assert.match(verified.cookie,/HttpOnly; Secure; SameSite=Lax/);
 assert.equal((await call('verify',{email:'person@personal.test',code:lastCode})).status,400,'OTP single-use');
 const p=await call('profile',{first:'Тест',last:'Участник',agglomeration:'Москва',consent:true});assert.equal(p.status,200);assert.equal(p.value.agglomeration,'Москва');assert.equal(p.value.tickets.length,1);assert.match(p.value.number,/^1-[1-9]{3}$/);assert.notEqual(p.value.number,'1-111');
 assert.equal((await call('logout')).status,200);
 const loginEmail='person@personal.test';
 assert.equal((await call('code',{personalDataConsent:true,email:loginEmail},'')).value.sent,true);
 const requestedCode=lastCode;
 assert.equal((await call('code',{personalDataConsent:true,email:loginEmail},'')).value.reason,'code_pending');
 const relogin=await call('verify',{email:loginEmail,code:requestedCode},'');
 assert.equal(relogin.status,200,'The first email still works after a throttled repeat request');
 assert.deepEqual(relogin.value.tickets,p.value.tickets);
 session=relogin.cookie.split(';')[0];
 const download=await GET(new Request('https://test.invalid/api/participant?ticket='+p.value.tickets[0].id,{headers:{Cookie:session}}));
 assert.equal(download.status,200);
 const downloadedSvg=await download.text();
 assert.ok(downloadedSvg.includes(brandWordmark),'Standalone ticket embeds the Cyrillic brand vector');
 assert.ok(downloadedSvg.includes('>'+p.value.number+'</text>'),'The printed ticket displays the assigned number');
 const again=await call('profile',{first:'Тест',last:'Участник',agglomeration:'Москва',consent:true});assert.deepEqual(again.value.tickets,p.value.tickets,'Retry returns the same registration ticket');
 assert.equal((await call('reward')).status,400,'No unearned ticket');
 async function play(body,cookie=session){
  const response=await games.POST(new Request('https://test.invalid/api/games',{method:'POST',headers:{Origin:'https://test.invalid',Cookie:cookie},body:JSON.stringify(body)}));
  assert.equal(response.status,200);return await response.json();
 }
 async function practice(body,cookie=''){
  const response=await games.POST(new Request('https://test.invalid/api/games',{method:'POST',headers:{Origin:'https://test.invalid',Cookie:cookie},body:JSON.stringify(body)}));
  assert.equal(response.status,200);
  return {data:await response.json(),cookie:response.headers.get('set-cookie').split(';')[0]};
 }
 const practiceSession=crypto.randomUUID();
 const practiceStart={action:'start',game:'pelsh',practiceSession};
 const guestPractice=await practice(practiceStart);
 const practiceRound=guestPractice.data.round;
 assert.equal(practiceRound.guest,true);
 assert.equal((await practice(practiceStart,guestPractice.cookie)).data.round.id,practiceRound.id,'Guest cannot skip to a different question');
 const practiceChoice=practiceRound.choices.find(c=>c.title===playable.pelsh[0].title);
 const guestSolved=await practice({action:'answer',roundId:practiceRound.id,answer:practiceChoice.id,practiceSession},guestPractice.cookie);
 assert.equal(guestSolved.data.round.solved,true);
 assert.equal(guestSolved.data.profile,undefined);
 const resumedPractice=await practice(practiceStart,guestPractice.cookie);
 assert.equal(resumedPractice.data.round.id,practiceRound.id);
 assert.equal(resumedPractice.data.round.finished,true,'Guest can only reopen the completed trial on the same page');
 const refreshedPractice=await practice({...practiceStart,practiceSession:crypto.randomUUID()},guestPractice.cookie);
 assert.notEqual(refreshedPractice.data.round.id,practiceRound.id);
 assert.equal(refreshedPractice.data.round.finished,false,'A fresh page can replay the trial with the same browser cookie');
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM game_completions WHERE user LIKE 'guest:%'").get().n,0);
 assert.equal(playable.pelsh.length,10);
 for(const [i,q] of playable.pelsh.entries()){
  const {round}=await play({action:'start',game:'pelsh'});
  assert.equal(round.cueNumber,i+1);
  assert.deepEqual(round.choices.map(c=>c.title).sort(),[q.title,...q.distractors].sort());
  assert.equal(round.clips.length,7);
  for(const url of round.clips)assert.ok((await fs.stat('public'+url)).size>500);
  const choose=title=>play({action:'answer',roundId:round.id,answer:round.choices.find(c=>c.title===title).id});
  assert.equal((await choose(q.distractors[0])).round.solved,false);
  const solved=await choose(q.title);
  assert.equal(solved.profile.gameProgress.pelsh.solved,i+1);
  assert.equal(hasCompletedBothGames(solved.profile.gameProgress),false,'The cabinet should still direct the participant to the games');
  assert.equal(solved.profile.tickets.length,1,'Completing the music game alone does not award a ticket');
  assert.equal((await choose(q.title)).profile.tickets.length,1,'Retry cannot award a ticket before both games are complete');
  clock+=61000;
 }
 assert.equal((await call('reward')).status,400,'Manual claim requires both games');
 for(let i=0;i<playable.yak.length;i++){
  const {round}=await play({action:'start',game:'yak'}),q=playable.yak.find(q=>q.hint===round.hint);
  let result;
  for(const letter of new Set(q.answer))result=await play({action:'letter',letter,roundId:round.id});
  assert.equal(result.profile.gameProgress.yak.solved,i+1);
  assert.equal(hasCompletedBothGames(result.profile.gameProgress),i===playable.yak.length-1);
  assert.equal(result.profile.tickets.length,i===playable.yak.length-1?2:1,'Only completing both games awards the second ticket');
  clock+=61000;
 }
 const repeat=await call('reward');assert.equal(repeat.value.tickets.length,2);assert.equal(repeat.value.number,p.value.number,'The registration ticket stays first regardless of its number');assert.deepEqual((await call('reward')).value.tickets,repeat.value.tickets,'Second ticket is idempotent');
 objects.set('event/legacy-fixture', new ArrayBuffer(17));
 const form=new FormData();form.set('file',new File([new Uint8Array([137,80,78,71])],'photo.png',{type:'image/png'}));form.set('kind','photo');form.set('consent','true');const up=await POST(new Request('https://test.invalid/api/participant',{method:'POST',headers:{Origin:'https://test.invalid',Cookie:session},body:form}));assert.equal(up.status,200);const media=await up.json();
 assert.equal(sql.prepare("SELECT bytes FROM media_upload_usage WHERE object_key=''").get().bytes,17);
 objects.delete('event/legacy-fixture');
 assert.equal(objects.size,1);assert.equal((await GET(new Request('https://test.invalid/api/participant?media='+media.id,{headers:{Cookie:session}}))).status,200);assert.equal((await GET(new Request('https://test.invalid/api/participant?media='+media.id))).status,401,'Files are private');
 assert.equal((await call('message',{kind:'greeting',recipient:'Команда',body:'С Новым годом!',mediaId:media.id})).status,200);assert.equal((await call('deleteMedia',{id:media.id})).status,200);assert.equal(objects.size,0);
 const contact={email:'reply@example.test',body:'Тест обращения',recipient:'Поддержка'};
 assert.equal((await call('contact',contact,'')).status,401,'Guest contact requires sign-in');
 assert.equal((await call('message',{kind:'greeting',body:'Тест'},'')).status,401,'Guest message requires sign-in');
 assert.equal((await POST(new Request('https://test.invalid/api/participant',{method:'POST',headers:{Origin:'https://test.invalid'},body:form}))).status,401,'Guest upload requires sign-in');
 for(let i=0;i<5;i++)assert.equal((await call('contact',contact)).status,200);
 assert.equal((await call('contact',contact)).status,429);
 const owner=sql.prepare("SELECT id FROM participants WHERE email='person@personal.test'").get().id;
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM messages WHERE kind='support' AND user=?").get(owner).n,5);
 let sentMail=[];
 globalThis.fetch=async(url,init)=>{assert.equal(url,'https://api.resend.com/emails');sentMail.push(JSON.parse(init.body));return new Response('{"id":"test-mail"}',{status:200})};
 async function broadcast(values={},cookie=session,ip='broadcast-test',origin='https://test.invalid'){
  const form=new FormData();
  const base={id:crypto.randomUUID(),kind:'greeting',name:'Тестовый коллега',position:'Редактор',recipient:'Команда',body:'С Новым годом!',...(values.kind==='postcard'?{}:{consent:'true'}),...values};
  for(const [key,value] of Object.entries(base))form.set(key,value);
  const r=await messagesRoute.POST(new Request('https://test.invalid/api/messages',{method:'POST',headers:{Origin:origin,Cookie:cookie,'cf-connecting-ip':ip},body:form}));
  return {status:r.status,value:await r.json()};
 }
 const order={kind:'order',track:'Исполнитель — Песня',recipient:'Редактор радио',body:'Для команды'};
 const postcard={kind:'postcard',template:'snow-mail',email:'colleague@company.test'};
 const audio=new File([new Uint8Array([1,2,3,4])],'voice.webm',{type:'audio/webm'});
 const photo=new File([new Uint8Array([137,80,78,71])],'photo.png',{type:'image/png'});
 const video=new File([new Uint8Array([1,2,3,4])],'clip.mp4',{type:'video/mp4'});
 assert.equal((await broadcast({},'','','https://evil.invalid')).status,403);
 for(const values of [{},postcard,{track:order.track},{file:photo},{file:audio},{file:video},{...order,file:video}]){
  assert.equal((await broadcast(values,'')).status,401,'Guest submission is rejected before storing');
 }
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM broadcast_posts').get().n,0);
 assert.equal(objects.size,0);
 const orderId=crypto.randomUUID();
 assert.equal((await broadcast({...order,id:orderId},'')).status,200);
 assert.equal((await broadcast({...order,id:orderId},'')).status,200);
 assert.equal(sql.prepare('SELECT user FROM broadcast_posts WHERE id=?').get(orderId).user,null);
 for(let i=0;i<4;i++)assert.equal((await broadcast({...order,kind:'greeting'},'')).status,200,'Existing song-order payload remains accepted');
 assert.equal((await broadcast(order,'')).status,429,'Guest song orders retain per-IP limit');
 assert.equal((await broadcast({consent:'false'})).status,400);
 assert.equal((await broadcast({body:''})).status,400);
 assert.equal((await broadcast({agglomeration:'  '})).status,400);
 const greetingId=crypto.randomUUID();
 assert.equal((await broadcast({id:greetingId,agglomeration:'  Беларусь  '})).status,200);
 assert.equal((await broadcast({id:greetingId,agglomeration:'Беларусь'},session,'new-ip')).status,200);
 assert.equal(sql.prepare('SELECT user FROM broadcast_posts WHERE id=?').get(greetingId).user,owner);
 const recorded=await broadcast({body:'',file:audio});
 assert.equal(recorded.status,200);
 assert.equal((await broadcast({file:photo})).status,200);
 assert.equal((await broadcast({file:video})).status,200);
 assert.equal(objects.size,3);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM media WHERE user=?').get(owner).n,3);
 const rec=sql.prepare('SELECT media_id FROM broadcast_posts WHERE id=?').get(recorded.value.id);
 assert.equal((await GET(new Request('https://test.invalid/api/participant?media='+rec.media_id))).status,401);
 const cardId=crypto.randomUUID();
 const card=await broadcast({...postcard,id:cardId,body:'<script>alert(1)</script> С праздником!'});
 assert.equal(card.value.delivery,'sent');
 assert.equal(sentMail.length,1);
 assert.ok(sentMail[0].html.includes('&lt;script&gt;'));
 assert.ok(!sentMail[0].html.includes('<script>'));
 const [inlineCard]=sentMail[0].attachments;
 assert.equal(inlineCard.content_id,'postcard-'+cardId+'@invitrotv.ru');
 assert.ok(sentMail[0].html.includes('src="cid:'+inlineCard.content_id+'"'));
 assert.equal(inlineCard.content_type,'image/jpeg');
 assert.equal(inlineCard.content,await fs.readFile('lib/assets/postcards/snow-mail.jpg','base64'));
 assert.equal((await broadcast({...postcard,id:cardId})).status,200);
 assert.equal(sentMail.length,1);
 assert.equal((await broadcast({},session,'different-ip')).status,429,'Changing IP cannot reset the signed-in quota');
 clock+=3600001;
 delete bindings.RESEND_API_KEY;
 const queued=await broadcast(postcard);
 assert.equal(queued.value.delivery,'queued');
 bindings.RESEND_API_KEY='test-only-transport';
 globalThis.fetch=async()=>new Response('{}',{status:503});
 assert.equal((await broadcast({...postcard,template:'space-new-year'})).value.delivery,'queued');
 assert.equal((await studioRoute.GET(new Request('https://test.invalid/api/studio'))).status,403,'Queue is not public');
 bindings.STUDIO_ACCESS_TOKEN='test-editor';
 bindings.STUDIO_LOGIN='test-user';
 bindings.STUDIO_PASSWORD='Тестовый пароль 2026';
 const {studioAuthorization}=await import(pathToFileURL(path.join(dir,'studio-auth.mjs')).href);
 const studioStatus=async authorization=>(await studioRoute.GET(new Request('https://test.invalid/api/studio',{
  headers:{Authorization:authorization}
 }))).status;
 assert.equal(await studioStatus(studioAuthorization(bindings.STUDIO_PASSWORD)),200,'Studio password works without a username');
 assert.equal(await studioStatus(studioAuthorization(bindings.STUDIO_ACCESS_TOKEN)),200,'Team password works in the same form');
 assert.equal(await studioStatus(studioAuthorization(bindings.STUDIO_PASSWORD,bindings.STUDIO_LOGIN)),200,'Existing Basic API clients still work');
 assert.equal(await studioStatus(studioAuthorization('wrong')),403,'Wrong password stays unauthorized');
 assert.equal(await studioStatus(studioAuthorization('',bindings.STUDIO_LOGIN)),403,'A username alone is insufficient');
 const studio=await studioRoute.GET(new Request('https://test.invalid/api/studio',{headers:{Authorization:'Bearer test-editor'}}));
 assert.equal(studio.status,200);
 const studioData=await studio.json();
 assert.equal(studioData.posts.length,12);
 assert.equal(studioData.posts.find(p=>p.id===cardId).body,null);
 assert.equal(studioData.posts.find(p=>p.id===greetingId).agglomeration,'Беларусь');
 assert.ok(studioData.posts.every(p=>!('ip' in p)));
 const queue=async query=>{
  const response=await studioRoute.GET(new Request('https://test.invalid/api/studio?section='+query,{headers:{Authorization:'Bearer test-editor'}}));
  const data=await response.json();
  assert.equal(response.status,200,JSON.stringify(data.error));
  return data;
 };
 assert.equal((await studioRoute.GET(new Request('https://test.invalid/api/studio?section=orders'))).status,403);
 const greetings=await queue('greetings');
 assert.deepEqual(greetings.counts,{greetings:5,orders:5,postcards:3,messages:5,files:3});
 assert.ok(greetings.rows.some(row=>row.id===greetingId && row.details.includes('Беларусь')));
 assert.ok(greetings.rows.every(row=>row.id!==orderId && row.id!==cardId));
 assert.equal((await queue('greetings&filter=media')).total,3);
 assert.equal((await queue('greetings&filter=text')).total,2);
 assert.equal((await queue('files&filter=audio')).rows[0].media,rec.media_id);
 assert.equal((await queue('messages&filter=support')).total,5);
 assert.ok((await queue('orders&filter=dedication')).rows.every(row=>row.track===order.track && row.body===order.body));
 const cards=await queue('postcards');
 assert.ok(cards.rows.every(row=>!('body' in row) && !('template' in row) && !('ip' in row)));
 assert.equal(cards.rows.at(-1).id,cardId);
 assert.equal((await queue('postcards&sort=oldest')).rows[0].id,cardId);
 assert.equal((await queue('postcards&filter=queued')).total,2);
 for(const query of ['orders&filter=queued','constructor','postcards&page=-1']){
  assert.equal((await studioRoute.GET(new Request('https://test.invalid/api/studio?section='+query,{headers:{Authorization:'Bearer test-editor'}}))).status,400);
 }
 sql.exec('SAVEPOINT queue_test');
 sql.exec(`WITH RECURSIVE series(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM series WHERE i<510)
  INSERT INTO broadcast_posts(id,kind,sender_name,position,recipient,recipient_email,body,template,track,ip,state,delivery,created)
  SELECT 'ord-'||i,'greeting','Тест','','Редактор радио','','Заказ песни','','Хит','','saved','editor',1 FROM series`);
 const firstPage=await queue('orders'),secondPage=await queue('orders&page=1');
 assert.equal(firstPage.total,515);
 assert.equal((await queue('orders&page=17')).rows.length,5);
 assert.equal(new Set([...firstPage.rows,...secondPage.rows].map(row=>row.id)).size,60);
 assert.equal((await queue('orders&filter=dedication')).total,5);
 sql.exec('ROLLBACK TO queue_test; RELEASE queue_test');
 const studioMedia=await studioRoute.GET(new Request('https://test.invalid/api/studio?media='+rec.media_id,{headers:{Authorization:'Bearer test-editor'}}));
 assert.equal(studioMedia.status,200);
 assert.equal(studioMedia.headers.get('Content-Type'),'audio/webm');
 assert.deepEqual(new Uint8Array(await studioMedia.arrayBuffer()),new Uint8Array([1,2,3,4]));
 globalThis.fetch=async()=>new Response('{}',{status:200});
 const retry=await studioRoute.POST(new Request('https://test.invalid/api/studio',{method:'POST',headers:{Authorization:'Bearer test-editor',Origin:'https://test.invalid','Content-Type':'application/json'},body:JSON.stringify({id:queued.value.id})}));
 assert.equal((await retry.json()).delivery,'sent');
 assert.equal((await queue('postcards&filter=queued')).total,1);
 assert.equal((await queue('postcards&filter=sent')).total,2);
 console.log('PASS: studio categories, filters, private postcard contents, delivery state, order and pagination.');
 const logout = await call('logout');
 assert.match(logout.cookie, /invitro_session=; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=0/);
 assert.match(logout.cookie, /__Host-invitro-support=; Max-Age=0; Path=\/; Secure; HttpOnly; SameSite=Lax/);
 assert.equal((await broadcast({},session)).status,401,'Revoked session cannot submit');
 const control=await import(pathToFileURL(path.join(dir, 'control.mjs')).href);
 const search=async(query,authorized=true)=>{
  const response=await control.GET(new Request('https://test.invalid/api/control?'+query,
   {headers:authorized?{Authorization:'Bearer test-editor'}:{}}));
  return {status:response.status,data:await response.json()};
 };
 for(const [index,id] of [112,6023,6203,6221,6249,6429,7429,7001,10112].entries()){
  if(sql.prepare('SELECT 1 FROM tickets WHERE id=?').get(id))continue;
  const user='draw-fixture-'+index;
  sql.prepare('INSERT INTO participants(id,email,first,last,created) VALUES(?,?,?,?,?)').run(user,user+'@company.test','Тест','Розыгрыш',clock);
  sql.prepare('INSERT INTO tickets(id,user,kind,created) VALUES(?,?,?,?)').run(id,user,'registration',clock);
 }
 assert.equal((await search('drawn=07-428',false)).status,401);
 for(const input of ['07-428','07428','7-824']){
  const result=await search('drawn='+input);
  assert.equal(result.status,200);
  assert.deepEqual(result.data.matches.map(row=>row.number),['7-248','7-428']);
 }
 assert.deepEqual((await search('drawn=07-022')).data.matches.map(row=>row.number),['7-022','7-202','7-220']);
 assert.deepEqual((await search('drawn=08-000')).data.matches.map(row=>row.number),['8-000']);
 assert.deepEqual((await search('drawn=07-999')).data.matches,[]);
 assert.equal((await search('drawn=00-428')).status,400);
 assert.equal((await search('ticket=07-428')).data.number,'7-428','Exact lookup still returns one ticket');
 assert.equal((await search('ticket=11-111')).data.number,'11-111');
 assert.equal((await search('ticket=1-111')).data.number,'1-111');
 const roundResults=await search('round=7-428');
 assert.equal(roundResults.status,200);
 assert.ok(roundResults.data.matches.some(row=>row.number==='7-428'));
 assert.ok(roundResults.data.matches.some(row=>row.number==='7-248'));
 assert.ok(roundResults.data.matches.every(row=>row.number.endsWith('8')));
 assert.equal((await search('round=7-428',false)).status,401);
 assert.equal((await search('ticket=07-824')).status,404,'Exact lookup does not fall back to issued permutations');

 const admin=await import(pathToFileURL(path.join(dir, 'admin.mjs')).href);
 const authHeaders={Authorization:'Bearer test-editor'};
 const registry=await import(pathToFileURL(path.join(dir,'registry.mjs')).href);
 const exportRound=(round,headers=authHeaders)=>registry.GET(new Request(
  'https://test.invalid/api/control/export?round='+encodeURIComponent(round),{headers}));
 assert.equal((await exportRound('7-428',{})).status,401);
 assert.equal((await exportRound('7-408')).status,400);
 assert.equal((await exportRound('')).status,400);
 const response=await exportRound('07–428');
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 const contacts=(await response.json()).rows;
 assert.deepEqual(contacts.map(row=>row.number),roundResults.data.matches.map(row=>row.number));
 assert.ok(roundResults.data.matches.every(row=>!('email' in row)));
 const {prizeMatches}=await import('../lib/event/drawn-ticket.ts');
 const {roundWorkbook}=await import('../lib/event/round-export.ts');
 const X=await import('xlsx');
 const groups=prizeMatches('7-428',roundResults.data.matches);
 const file=await roundWorkbook('7-428',groups,contacts);
 const sheet=X.read(await file.arrayBuffer()).Sheets['Розыгрыш 7-428'];
 const winners=X.utils.sheet_to_json(sheet);
 assert.equal(winners.length,contacts.length);
 assert.equal(winners[0]['Билет'],'7-428');
 assert.equal(winners[0]['Приз'],'Главный приз');
 assert.equal(winners.find(row=>row['Билет']==='8-428')['Приз'],'Дополнительный приз');
 assert.equal(winners.find(row=>row['Билет']==='7-248')['Приз'],'Массовый приз');
 for(const row of winners){
  const contact=contacts.find(item=>item.number===row['Билет']);
  assert.deepEqual([row['Фамилия'],row['Имя'],row['Агломерация'],row['Почта'],row['Выпавший номер']],
   [contact.last,contact.first,contact.agglomeration,contact.email,'7-428']);
 }
 await assert.rejects(roundWorkbook('7-428',groups,contacts.slice(1)),/Повторите поиск/);
 const onlySuffix=contacts.filter(row=>row.number!=='7-428');
 const noMain=await roundWorkbook('7-428',{...groups,main:null},onlySuffix);
 const suffixSheet=X.read(await noMain.arrayBuffer()).Sheets['Розыгрыш 7-428'];
 assert.ok(X.utils.sheet_to_json(suffixSheet).every(row=>row['Приз']!=='Главный приз'));
 for(const [q,expected] of [['1-111',['1-111']],['1111',['1-111']],['111',['1-111','11-111']]]){
  const res=await registry.GET(new Request('https://test.invalid/api/control/export?q='+q,{headers:authHeaders}));
  assert.equal(res.status,200);
  assert.deepEqual((await res.json()).rows.map(row=>row.number),expected);
 }
 const getReport=async()=>(await admin.GET(new Request('https://test.invalid/api/admin',{headers:authHeaders}))).json();
 const adminReady=async()=>(await getReport()).mailReady;
 const beforeRetirement=(await getReport()).counts;
 sql.exec('SAVEPOINT stats_retirement');
 // One valid ticket, one old suffix with a zero and one ticket outside the 13 configured groups.
 for(const id of [12889,1,98112])sql.prepare('INSERT INTO cancelled_tickets(id,created) VALUES(?,?)').run(id,clock);
 const afterRetirement=(await getReport()).counts;
 assert.equal(afterRetirement.totalTickets,beforeRetirement.totalTickets-1);
 assert.equal(afterRetirement.retired,beforeRetirement.retired+1);
 assert.equal(afterRetirement.totalParticipants,Math.floor(afterRetirement.totalTickets/2));
 sql.exec('ROLLBACK TO stats_retirement; RELEASE stats_retirement');
 globalThis.fetch=async (url,init)=>{
  assert.equal(url,'https://api.resend.com/emails');
  lastCode=JSON.parse(init.body).text.match(/код: (\d{6})/)[1];
  return new Response('{}');
 };
 const legacyEmail='legacy-mail@company.test';
 assert.equal((await call('code',{personalDataConsent:true,email:legacyEmail})).status,200);
 const legacyCode=lastCode;
 bindings.SMTP_USER='test-smtp-user';
 assert.equal(await adminReady(),false,'Incomplete SMTP credentials must not select Resend');
 bindings.SMTP_PASSWORD='test-smtp-password';
 bindings.MAIL_OTP_SECRET='test-project-secret';
 assert.equal(await adminReady(),true);
 assert.equal((await call('verify',{email:legacyEmail,code:legacyCode})).status,200,'In-flight Resend codes survive the switch');
 delete bindings.RESEND_API_KEY;
 assert.equal(await adminReady(),true,'SMTP and a project OTP secret suffice without a domain list');
 const setRegistration=async open=>admin.POST(new Request('https://test.invalid/api/admin',{
  method:'POST',headers:{...authHeaders,Origin:'https://test.invalid','Content-Type':'application/json'},
  body:JSON.stringify({action:'settings',open,groups:13}),
 }));
 assert.equal((await (await setRegistration(false)).json()).config.open,0);
 const reopened=await setRegistration(true);
 assert.equal(reopened.status,200,'Admin can open registration without a domain list');
 assert.equal((await reopened.json()).config.open,1);
 globalThis.fetch=async()=>{throw new Error('SMTP must not fall through to Resend')};
 const smtpMessages=[];
 let rejectSmtp=true;
 globalThis.__testSmtp=async(options,message)=>{
  assert.equal(options.host,'smtp.go2.unisender.ru');
  assert.equal(options.port,587);
  assert.equal(options.secure,false);
  assert.equal(options.requireTLS,true);
  assert.equal(options.tls.servername,options.host);
  assert.equal(options.auth.pass,'test-smtp-password');
  assert.equal(message.from,bindings.MAIL_FROM);
  smtpMessages.push(message);
  return rejectSmtp?{accepted:[],rejected:[message.to]}:{accepted:[message.to],rejected:[]};
 };
 const smtpEmail='smtp@another.test';
 assert.equal((await call('code',{personalDataConsent:true,email:smtpEmail})).status,503,'SMTP rejection does not report successful sending');
 rejectSmtp=false;
 assert.equal((await call('code',{personalDataConsent:true,email:smtpEmail})).status,200,'Failed SMTP sends release the code for retry');
 const {text:otpText,html:otpHtml}=smtpMessages.at(-1);
 const otpCode=otpText.match(/код: (\d{6})/)[1];
 assert.match(otpHtml,/<h1[^>]*>Ваш код входа<\/h1>/);
 assert.ok(otpHtml.includes('>'+otpCode+'<'),'Both versions contain the same uninterrupted OTP');
 const smtpProfile=await call('verify',{email:smtpEmail,code:otpCode});
 assert.equal(smtpProfile.status,200);
 const smtpSession=smtpProfile.cookie.split(';')[0];
 const smtpTicket=await call('profile',{first:'Тест',last:'Почта',agglomeration:'Центр компетенций',consent:true},smtpSession);
 assert.equal(smtpTicket.value.agglomeration,'Центр компетенций');
 assert.equal(smtpTicket.value.tickets.length,1);
 const ticketMessage=smtpMessages.at(-1);
 assert.match(ticketMessage.messageId,/^<ticket-\d+-\d+@invitrotv\.ru>$/);
 assert.ok(ticketMessage.html.includes('>'+smtpTicket.value.number+'<'),'HTML displays the issued ticket number');
 assert.ok(ticketMessage.text.includes(smtpTicket.value.number),'Text displays the same ticket number');
 assert.equal(ticketMessage.attachments[0].encoding,'base64');
 const mailedSvg=Buffer.from(ticketMessage.attachments[0].content,'base64').toString('utf8');
 assert.match(mailedSvg,/<svg/);
 assert.ok(mailedSvg.includes(smtpTicket.value.number));
 assert.doesNotMatch(mailedSvg,/23 декабря|23 ДЕКАБРЯ|12:00|invitrotv\.ru/);
 const studioWithSmtp=await studioRoute.GET(new Request('https://test.invalid/api/studio',{headers:authHeaders}));
 assert.equal((await studioWithSmtp.json()).mailReady,true);
 const smtpCard=await broadcast({kind:'postcard',template:'warm-radio',email:'colleague@company.test'},smtpSession,'smtp-test');
 assert.equal(smtpCard.value.delivery,'sent');
 assert.match(smtpMessages.at(-1).html,/УТРЕННЯЯ ПОЧТА/);
 const smtpPostcard=smtpMessages.at(-1);
 const [art]=smtpPostcard.attachments;
 assert.equal(art.contentType,'image/jpeg');
 assert.equal(art.encoding,'base64');
 assert.ok(smtpPostcard.html.includes('src="cid:'+art.cid+'"'));
 assert.equal(art.content,await fs.readFile('lib/assets/postcards/warm-radio.jpg','base64'));
 const quota = await import(pathToFileURL(path.join(dir, 'participant-media.mjs')).href);
 const sample = new File([new Uint8Array([1, 2, 3])], 'test.mp3', { type: 'audio/mpeg' });
 const reserve = sql.prepare('INSERT INTO media_upload_usage (object_key, bytes, owner) VALUES (?, ?, ?)');
 const clear = sql.prepare('DELETE FROM media_upload_usage WHERE object_key=?');
 const used = sql.prepare('SELECT SUM(bytes) AS total FROM media_upload_usage').get().total;
 reserve.run('site-quota-fixture', quota.mediaLimit - used - sample.size, null);
 const concurrent = await Promise.allSettled([
  quota.putMedia('event/quota-one', sample, sample.type),
  quota.putMedia('event/quota-two', sample, sample.type),
 ]);
 assert.deepEqual(concurrent.map(result => result.status).sort(), ['fulfilled', 'rejected']);
 assert.equal(concurrent.find(result => result.status==='rejected').reason.status, 507);
 const uploadedKey = objects.has('event/quota-one') ? 'event/quota-one' : 'event/quota-two';
 await quota.deleteMedia(uploadedKey);
 await quota.putMedia('event/quota-retry', sample, sample.type);
 await quota.deleteMedia('event/quota-retry');
 clear.run('site-quota-fixture');

 reserve.run('account-quota-fixture', quota.accountMediaLimit, 'quota-account');
 await assert.rejects(quota.putMedia('participants/quota', sample, sample.type, 'quota-account'), { status: 507 });
 clear.run('account-quota-fixture');

 const participantUsed = sql.prepare('SELECT COALESCE(SUM(bytes),0) AS total FROM media_upload_usage WHERE owner IS NOT NULL').get().total;
 reserve.run('participant-quota-fixture', quota.participantMediaLimit - participantUsed, 'other-accounts');
 await assert.rejects(quota.putMedia('participants/quota', sample, sample.type, 'quota-account'), { status: 507 });
 await quota.putMedia('event/editor-reserve', sample, sample.type);
 await quota.deleteMedia('event/editor-reserve');
 clear.run('participant-quota-fixture');

 const largeBody = new ReadableStream({
  start(controller) {
   controller.enqueue(new TextEncoder().encode('--test\r\nContent-Disposition: form-data; name="file"; filename="clip.mp4"\r\n\r\n'));
   controller.enqueue(new Uint8Array(1024 ** 2 + 5));
   controller.close();
  },
 });
 const chunked = new Request('https://test.invalid/api/messages', { method: 'POST',
  headers: { 'content-type': 'multipart/form-data; boundary=test' }, body: largeBody, duplex: 'half' });
 await assert.rejects(quota.readUploadForm(chunked, 0, 'Лимит файла'), { status: 413 });

 const resetRoute=await import(pathToFileURL(path.join(dir,'reset-registration.mjs')).href);
 const resetTicket=smtpTicket.value.tickets[0].id, resetUser=smtpTicket.value.id;
 const reset=(user=resetUser,auth=authHeaders,origin='https://test.invalid')=>resetRoute.POST(new Request('https://test.invalid/api/control/reset-registration',{
  method:'POST',headers:{...auth,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({ticket:resetTicket,participant:user})}));
 assert.equal((await reset(resetUser,{})).status,401);
 assert.equal((await reset(resetUser,authHeaders,'https://elsewhere.test')).status,403);
 assert.equal((await reset('wrong-owner')).status,409);
 sql.prepare('INSERT OR REPLACE INTO overlay_state(id,ticket,visible,updated) VALUES(1,?,1,?)').run(resetTicket,clock);
 assert.equal((await reset()).status,409);
 sql.exec('DELETE FROM overlay_state');
 const winnerConfig=JSON.stringify({winners:[{ticket:resetTicket}]});
 sql.prepare('INSERT OR REPLACE INTO event_control(id,draft,published,updated) VALUES(1,?,?,?)').run('{}',winnerConfig,clock);
 assert.equal((await reset()).status,409);
 sql.exec('DELETE FROM event_control');
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM cancelled_tickets WHERE id=?').get(resetTicket).n,0);
 sql.prepare("UPDATE ticket_mail SET state='sending',attempted=? WHERE ticket=?").run(clock,resetTicket);
 assert.equal((await reset()).status,409);
 sql.prepare("UPDATE ticket_mail SET state='sent' WHERE ticket=?").run(resetTicket);
 clock+=61000;
 assert.equal((await call('code',{personalDataConsent:true,email:smtpEmail})).status,200);
 const preResetOtp=smtpMessages.at(-1).text.match(/код: (\d{6})/)[1];

 const resetBonus=11000+112;
 sql.prepare("INSERT INTO tickets(id,user,kind,created) VALUES(?,?,'activity',?)").run(resetBonus,resetUser,clock);
 sql.prepare("INSERT INTO game_completions(user,game,question) VALUES(?,'yak','test')").run(resetUser);
 assert.deepEqual(await (await reset()).json(),{ok:true,removedTickets:2});
 assert.equal((await reset()).status,409);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM tickets WHERE user=?').get(resetUser).n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ticket_mail WHERE ticket=?').get(resetTicket).n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM game_completions WHERE user=?').get(resetUser).n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM cancelled_tickets WHERE id IN (?,?)').get(resetTicket,resetBonus).n,2);
 assert.equal((await GET(new Request('https://test.invalid/api/participant',{headers:{Cookie:smtpSession}}))).status,401);
 assert.equal((await call('verify',{email:smtpEmail,code:preResetOtp})).status,400);
 assert.throws(()=>sql.prepare('INSERT INTO overlay_state(id,ticket,visible,updated) VALUES(1,?,1,?)').run(resetTicket,clock),/ticket_cancelled/);
 clock+=61000;
 assert.equal((await call('code',{personalDataConsent:true,email:smtpEmail})).status,200);
 const newOtp=smtpMessages.at(-1).text.match(/код: (\d{6})/)[1];
 const resetLogin=await call('verify',{email:smtpEmail,code:newOtp});
 assert.equal(resetLogin.status,200);
 assert.equal(resetLogin.value.tickets.length,0);
 assert.equal(resetLogin.value.first,'');
 const reissued=await call('profile',{first:'Новый',last:'Участник',agglomeration:'Юг',consent:true},resetLogin.cookie.split(';')[0]);
 assert.equal(reissued.status,200);
 assert.equal(reissued.value.tickets.length,1);
 assert.ok(![resetTicket,resetBonus].includes(reissued.value.tickets[0].id));
 assert.equal((await reset()).status,409);
 console.log('PASS: authorized registration reset, old ticket retirement, winner safeguards, fresh OTP and re-registration.');

 // Start both HTTP handlers after their sessions are verified. This reliably makes a
 // separate history read and later allocation race, without peeking at the game SQL.
 async function twoTabStarts(game,cookie,tabs) {
  let arrivals=0, release;
  const gate=new Promise(resolve=>{release=resolve});
  bindings.DB.prepare=query=>{
   const statement=prepare(query);
   if(query.startsWith('SELECT user FROM sessions WHERE')) {
    const read=statement.first;
    statement.first=async ()=>{
     const row=await read();
     if(++arrivals===2)release();
     await gate;
     return row;
    };
   }
   return statement;
  };
  try {
   return await Promise.all(tabs.map(async practiceSession=>{
    const response=await games.POST(new Request('https://test.invalid/api/games',{
     method:'POST',headers:{Origin:'https://test.invalid',Cookie:cookie},
     body:JSON.stringify({action:'start',game,practiceSession})
    }));
    return {status:response.status,body:await response.json()};
   }));
  } finally {bindings.DB.prepare=prepare;}
 }
 const {hash}=await import(pathToFileURL(path.join(dir,'server.mjs')).href);
 for(const game of ['yak','pelsh']) {
  const bank=playable[game];
  const user=crypto.randomUUID(),sessionToken=crypto.randomUUID(),cookie='invitro_session='+sessionToken;
  sql.prepare('INSERT INTO participants(id,email,first,last,agglomeration,created) VALUES(?,?,?,?,?,?)')
   .run(user,user+'@test.invalid','Тест','Две вкладки','Юг',clock);
  sql.prepare('INSERT INTO sessions(hash,user,expires) VALUES(?,?,?)').run(await hash(sessionToken),user,clock+86400000);
  const tabs=[crypto.randomUUID(),crypto.randomUUID()];
  const roundQuestion=id=>sql.prepare('SELECT question FROM game_rounds WHERE id=? AND user=?').get(id,user)?.question;
  const addCompleted=sql.prepare('INSERT INTO game_completions(user,game,question) VALUES(?,?,?)');
  const priorRound=sql.prepare('INSERT INTO game_rounds(id,user,game,question,created,expires) VALUES(?,?,?,?,?,?)');

  // Only the last task is unseen; both pre-fix requests deterministically selected it.
  for(const [index,question] of bank.slice(0,-1).entries())
   priorRound.run(crypto.randomUUID(),user,game,question.id,clock-7200000+index,clock-3600000);
  const started=await twoTabStarts(game,cookie,tabs);
  assert.deepEqual(started.map(r=>r.status),[200,200]);
  const assigned=started.map(r=>roundQuestion(r.body.round.id));
  assert.equal(new Set(assigned).size,2,game+': simultaneous starts must return distinct tasks');
  assert.ok(assigned.includes(bank.at(-1).id),game+': the unseen task must be served');
  assert.ok(started.every(r=>r.body.round.played===0),'Opening a round does not solve it');

  // One unsolved task remains. Offer explicit resume instead of starting it twice.
  clock+=4000000;
  for(const question of bank.slice(0,-1))addCompleted.run(user,game,question.id);
  const last=await twoTabStarts(game,cookie,tabs);
  assert.deepEqual(last.map(r=>r.status).sort(),[200,409]);
  const startedIndex=last.findIndex(r=>r.status===200),remainingRound=last[startedIndex].body.round;
  const otherIndex=1-startedIndex,conflict=last[otherIndex].body;
  assert.equal(roundQuestion(remainingRound.id),bank.at(-1).id);
  assert.equal(remainingRound.played,bank.length-1);
  assert.equal(conflict.resumeRoundId,remainingRound.id);
  const resumed=await play({game,action:'resume',roundId:conflict.resumeRoundId,practiceSession:tabs[otherIndex]},cookie);
  assert.equal(resumed.round.id,remainingRound.id);
  assert.equal(resumed.round.played,bank.length-1);

  // The fake clock is fixed; a full replay must rotate even for starts in the same millisecond.
  clock+=4000000;
  addCompleted.run(user,game,bank.at(-1).id);
  const replayed=[];
  for(let i=0;i<bank.length;i+=2) {
   const pair=await twoTabStarts(game,cookie,tabs);
   assert.ok(pair.every(r=>r.status===200&&r.body.round.played===bank.length));
   replayed.push(...pair.map(r=>roundQuestion(r.body.round.id)));
  }
  assert.deepEqual(replayed.toSorted(),bank.map(q=>q.id).toSorted(),game+': each replay task is assigned once');
 }
 console.log('PASS: two tabs receive distinct words and melodies, resume the last task, and rotate a full replay.');

 console.log('PASS: legacy media accounting, concurrent uploads, storage and account quotas, editor reserve and bounded multipart.');
 console.log('PASS: SMTP readiness, legacy OTP, accepted and rejected codes, SVG ticket and postcard.');
 console.log('PASS: confirmed-account text and media, guest song orders, per-user limits, idempotency, private files and postcard delivery.');
 console.log('PASS: mail gate, personal addresses, CSRF, OTP replay, sessions, profile, ticket idempotency, completion of both studios, two-ticket cap, private media, greetings, support and logout.');
}finally{Date.now=actualNow;globalThis.fetch=actualFetch;sql.close();await fs.rm(dir,{recursive:true,force:true});delete globalThis.__testEnv;delete globalThis.__testSmtp}

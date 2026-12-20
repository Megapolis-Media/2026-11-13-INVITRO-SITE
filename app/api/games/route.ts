import {db,identity,hash,token,fail,sameOrigin,accountWithReward,issue,queueMail,responseError} from '@/lib/participant/server';
import {deliverUserTickets} from '@/lib/participant/ticket-mail';
import {playable,requiredIds} from '@/lib/games/catalog';
import {forwardParticipation} from '@/lib/participant/forward';

export const dynamic='force-dynamic';
type Studio=keyof typeof playable;
type Row={id:string,user:string,game:Studio,question:string,letters:string,attempts:number,solved:number,created:number,expires:number};
const totals={yak:requiredIds.yak.length,pelsh:requiredIds.pelsh.length};
export async function GET(req: Request){
 const forwarded=await forwardParticipation(req);
 return forwarded??Response.json({totals},{headers:{'Cache-Control':'no-cache'}});
}

function options(q:typeof playable.pelsh[number]) {
 return [q.title,...q.distractors].sort((a,b)=>a.localeCompare(b,'ru')).map((title,i)=>({id:'choice-'+i,title}));
}
function details(r:Row){
 const q=playable[r.game].find(q=>q.id===r.question);
 if(!q)throw fail('Задания обновлены. Начните новый раунд.',409);
 const finished=!!r.solved||r.attempts>=6;
 return {id:r.id,game:r.game,letters:r.letters,attempts:r.attempts,solved:!!r.solved,finished,guest:r.user.startsWith('guest:'),
  ...('answer' in q ? {category:q.category,hint:q.hint,mask:[...q.answer].map(c=>finished||r.letters.includes(c)||!/[А-Я]/.test(c)?c:'•').join(''),answer:finished?q.answer:undefined}
   : {category:'',hint:'Назовите мелодию',mask:'',choices:options(q),audio:q.audio,
      cueNumber:playable.pelsh.indexOf(q)+1,
      clips:Array.from({length:7},(_,i)=>q.audio.replace(/7\.mp3$/, (i+1)+'.mp3')),answer:finished?q.title:undefined})};
}

// A page holds its latest unfinished round in each studio. Older rounds (including
// those created before page IDs existed) still determine progress and replay order.
async function startParticipantRound(user:string, game:Studio, pageId:string, now:number) {
 const d=db();
 const params=[user,game,JSON.stringify(playable[game].map(q=>q.id)),pageId,now];
 const candidates=`WITH rounds AS (
   SELECT id, question, solved, attempts, expires, page_id, rowid AS issued,
          ROW_NUMBER() OVER (PARTITION BY page_id ORDER BY rowid DESC) AS position
   FROM game_rounds WHERE user=?1 AND game=?2
  ), history AS (
   SELECT question, MAX(solved) AS solved, MAX(issued) AS last_issued,
          MAX(CASE WHEN page_id<>?4 AND position=1 AND solved=0 AND attempts<6 AND expires>?5 THEN id END) AS held_round
   FROM rounds GROUP BY question
  ), tasks AS (
   SELECT bank.value AS question, bank.key AS track_order, h.last_issued, h.held_round,
          (c.question IS NOT NULL OR COALESCE(h.solved,0)=1) AS solved
   FROM json_each(?3) bank
   LEFT JOIN history h ON h.question=bank.value
   LEFT JOIN game_completions c ON c.user=?1 AND c.game=?2 AND c.question=bank.value
  ), eligible AS (
   SELECT * FROM tasks WHERE solved=(SELECT MIN(solved) FROM tasks)
  )`;
 // The choice and the reservation are one SQLite write, including when two
 // Workers receive starts for the same participant in the same millisecond.
 const round=await d.prepare(`${candidates}
  INSERT INTO game_rounds(id,user,game,question,page_id,created,expires)
  SELECT ?6,?1,?2,question,?4,?5,?7 FROM eligible
  WHERE held_round IS NULL
    AND (SELECT COUNT(*) FROM game_rounds WHERE user=?1 AND created>?5-60000)<15
  ORDER BY last_issued, CASE WHEN ?2='pelsh' THEN track_order ELSE random() END
  LIMIT 1 RETURNING *, (SELECT SUM(solved) FROM tasks) AS played`)
  .bind(...params,crypto.randomUUID(),now+3600000).first<Row & {played:number}>();
 const headers={'Cache-Control':'no-store'};
 if(round)return Response.json({round:{...details(round),played:round.played},totals},{headers});

 const recent=await d.prepare('SELECT COUNT(*) AS n FROM game_rounds WHERE user=? AND created>?').bind(user,now-60000).first<{n:number}>();
 if((recent?.n||0)>=15)throw fail('Слишком быстро. Подождите минуту.',429);
 const held=await d.prepare(`${candidates} SELECT held_round AS id FROM eligible
  WHERE held_round IS NOT NULL ORDER BY last_issued LIMIT 1`).bind(...params).first<{id:string}>();
 if(!held)throw fail('Список заданий обновился. Загрузите задание ещё раз.',409);
 return Response.json({error:'Оставшиеся задания уже открыты в другой вкладке.',resumeRoundId:held.id},{status:409,headers});
}

export async function POST(req:Request){
 try{
  sameOrigin(req);
  const b=await req.json() as Record<string,unknown>;
  const forwarded=await forwardParticipation(req,b);
  if(forwarded)return forwarded;
  const d=db(),now=Date.now();
  const pageId=typeof b.practiceSession==='string'&&/^[a-f0-9-]{36}$/.test(b.practiceSession)?b.practiceSession:'';
  let user:string,guest=false;
  const headers:Record<string,string>={'Cache-Control':'no-store'};
  try{user=await identity(req)}catch(e){
   if((e as {status?:number}).status!==401)throw e;
   guest=true;
   const raw=req.headers.get('cookie')?.match(/(?:^|; )invitro_game=([a-f0-9-]{72})/)?.[1]||token();
   user='guest:'+await hash(pageId?raw+':'+pageId:raw);
   headers['Set-Cookie']=`invitro_game=${raw}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`;
  }
  if(b.action==='start'){
   const game=b.game;
   if(game!=='yak'&&game!=='pelsh')throw fail('Выберите игру.');
   const bank=playable[game];
   if(!bank.length)throw fail('Задания готовятся к эфиру.',503);
   if(!guest)return await startParticipantRound(user,game,pageId||crypto.randomUUID(),now);
   const recent=await d.prepare('SELECT COUNT(*) AS n FROM game_rounds WHERE user=? AND created>?').bind(user,now-60000).first<{n:number}>();
   if((recent?.n||0)>=15)throw fail('Слишком быстро. Подождите минуту.',429);
   const question=(game==='pelsh'?bank[0]:bank[crypto.getRandomValues(new Uint32Array(1))[0]%bank.length]).id;
   await d.prepare(`INSERT INTO game_rounds(id,user,game,question,created,expires)
     SELECT ?,?,?,?,?,? WHERE NOT EXISTS(
      SELECT 1 FROM game_rounds WHERE user=? AND game=? AND question IN (SELECT value FROM json_each(?))
     )`).bind(crypto.randomUUID(),user,game,question,now,now+3600000,user,game,JSON.stringify(requiredIds[game])).run();
   const round=await d.prepare(`SELECT * FROM game_rounds WHERE user=? AND game=? AND question IN (SELECT value FROM json_each(?))
     ORDER BY solved DESC,(attempts>=6) DESC,created,id LIMIT 1`)
    .bind(user,game,JSON.stringify(requiredIds[game])).first<Row>();
   if(!round)throw fail('Не удалось загрузить тренировочное задание.',503);
   return Response.json({round:{...details(round),played:round.solved?1:0},totals},{headers});
  }
  const r=await d.prepare('SELECT * FROM game_rounds WHERE id=? AND user=? AND (expires>? OR ?=1)').bind(String(b.roundId||''),user,now,guest?1:0).first<Row>();
  if(!r)throw fail('Раунд завершён. Начните следующий.',404);
  if(b.action!=='resume'&&!r.solved&&r.attempts<6){
   let correct=false,wrong=0,letter='';
   if(b.action==='letter'&&r.game==='yak'){
    letter=String(b.letter||'').toUpperCase().replaceAll('Ё','Е');
    if(!/^[А-Я]$/.test(letter))throw fail('Выберите букву.');
    const q=playable.yak.find(q=>q.id===r.question);
    if(!q)throw fail('Задания обновлены. Начните новый раунд.',409);
    if(r.letters.includes(letter))letter='';
    wrong=letter&&!q.answer.includes(letter)?1:0;
    correct=[...q.answer].every(c=>!/[А-Я]/.test(c)||r.letters.includes(c)||c===letter);
   }else if(b.action==='answer'&&r.game==='pelsh'){
    const q=playable.pelsh.find(q=>q.id===r.question);
    if(!q)throw fail('Задания обновлены. Начните новый раунд.',409);
    const choice=options(q).find(o=>o.id===b.answer);
    if(!choice)throw fail('Обновите задание и выберите один из ответов.');
    correct=choice.title===q.title;wrong=correct?0:1;
   }else throw fail('Недопустимое действие.');
   const updates=[d.prepare('UPDATE game_rounds SET letters=letters||?,attempts=attempts+?,solved=? WHERE id=? AND user=? AND solved=0 AND attempts=? AND letters=?')
    .bind(letter,wrong,correct?1:0,r.id,user,r.attempts,r.letters)];
   if(!guest&&correct)updates.push(
    d.prepare('INSERT OR IGNORE INTO game_completions(user,game,question) SELECT user,game,question FROM game_rounds WHERE id=? AND user=? AND solved=1').bind(r.id,user),
    issue(user,'activity'),queueMail(user)
   );
   await d.batch(updates);
  }
  const updated=await d.prepare('SELECT * FROM game_rounds WHERE id=? AND user=?').bind(r.id,user).first<Row>();
  const profile=guest?undefined:await accountWithReward(user);
  if(profile?.tickets.some(t=>t.kind==='activity'))await deliverUserTickets(user);
  const played=profile?.gameProgress[r.game].solved ?? (await d.prepare(
   'SELECT COUNT(DISTINCT question) AS n FROM game_rounds WHERE user=? AND game=? AND solved=1 AND question IN (SELECT value FROM json_each(?))'
  ).bind(user,r.game,JSON.stringify(requiredIds[r.game])).first<{n:number}>())?.n ?? 0;
  return Response.json({round:{...details(updated!),played},profile,totals},{headers});
 }catch(e){return responseError(e)}
}

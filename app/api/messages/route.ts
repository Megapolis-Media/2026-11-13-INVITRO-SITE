import {db,hash,sameOrigin,fail,responseError} from '@/lib/participant/server';
import {sessionProfile,type SessionProfile} from '@/lib/participant/session-profile';
import {postcards} from '@/lib/broadcast/catalog';
import {deliverPostcard} from '@/lib/broadcast/server';
import {deleteMedia, participantFileLimit, putMedia, readUploadForm} from '@/lib/participant/media';
export const dynamic='force-dynamic';
export async function POST(req:Request){
 let objectKey:string|undefined,postId:string|undefined;
 try{
  sameOrigin(req);
  const f=await readUploadForm(req, participantFileLimit, 'Максимальный размер файла — 25 МиБ.');
  const get=(key:string)=>String(f.get(key)||'').trim();
  const id=get('id'),intent=get('kind'),recipient=get('recipient'),email=get('email').toLowerCase(),body=get('body'),template=get('template'),track=get('track');
  const file=f.get('file'),attachment=file instanceof File&&file.size>0?file:null,type=attachment?.type.split(';')[0];
  // Song orders share the editor queue with greetings. Only their text-only form is public.
  const order=(intent==='order'||intent==='greeting')&&recipient==='Редактор радио'&&track.length>0&&track.length<=200
   &&body.length<=600&&!f.has('file')&&!email&&!template&&!f.has('agglomeration');
  const kind=intent==='order'?'greeting':intent;
  if(!/^[a-f0-9-]{36}$/.test(id)||!['greeting','postcard'].includes(kind))throw fail('Обновите форму и попробуйте ещё раз.');
  let owner:SessionProfile|null=null;
  try{owner=await sessionProfile(req)}catch(e){if(!order||(e as {status?:number}).status!==401)throw e}
  const user=owner?.id??null;
  if(!order&&(intent==='order'||track))throw fail('Закажите песню через «Стол заказов».');
  const name=(owner&&[owner.first,owner.last].filter(Boolean).join(' '))||get('name'),position=owner?(kind==='postcard'?owner.agglomeration:owner.position):get('position');
  const agglomeration=kind==='greeting'?get('agglomeration'):'';
  if(name.length<2||name.length>120||position.length>120||recipient.length<2||recipient.length>150||body.length>2000||track.length>200)throw fail('Проверьте имя, получателя и длину сообщения.');
  if(kind==='greeting'&&f.has('agglomeration')&&(agglomeration.length<2||agglomeration.length>120))throw fail('Проверьте название агломерации.');
  if(kind==='greeting'&&f.get('consent')!=='true')throw fail('Разрешите передать поздравление редактору эфира.');
  if(!body&&!attachment)throw fail('Добавьте текст или голосовое сообщение.');
  if(attachment&&(!user||attachment.size>participantFileLimit||!['image/jpeg','image/png','image/webp','audio/mpeg','audio/mp4','audio/webm','audio/ogg','audio/wav','video/mp4','video/webm','video/quicktime'].includes(type!)))throw fail('Прикрепите изображение, аудио или видео до 25 МБ.');
  if(kind==='postcard'&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!postcards.some(t=>t.id===template)||!body||body.length>600||attachment))throw fail('Для открытки нужны адрес коллеги, шаблон и текст до 600 символов.');
  const d=db(),ip=await hash(req.headers.get('cf-connecting-ip')||'unknown'),now=Date.now();
  const existing=await d.prepare('SELECT state,delivery,ip,user FROM broadcast_posts WHERE id=?').bind(id).first<any>();
  if(existing){if(user?existing.user!==user:existing.user||existing.ip!==ip)throw fail('Создайте новое поздравление.',409);if(existing.state!=='saved')throw fail('Сообщение ещё сохраняется. Повторите через минуту.',409);return Response.json({saved:true,id,delivery:existing.delivery==='sending'?'queued':existing.delivery},{headers:{'Cache-Control':'no-store'}})}
  // The rate limit and reservation are one statement, including concurrent requests.
  const reserved=await d.prepare("INSERT INTO broadcast_posts(id,user,kind,sender_name,position,agglomeration,recipient,recipient_email,body,template,track,ip,state,delivery,created,attempted) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,'saving',?,?,0 WHERE (SELECT COUNT(*) FROM broadcast_posts WHERE ((CAST(? AS TEXT) IS NOT NULL AND user=?) OR (CAST(? AS TEXT) IS NULL AND ip=?)) AND created>?)<5 RETURNING id").bind(id,user,kind,name,position,agglomeration,recipient,email,body,template,track,ip,kind==='postcard'?'queued':'editor',now,user,user,user,ip,now-3600000).first();
  if(!reserved)throw fail('Можно передать до пяти поздравлений в час. Попробуйте немного позже.',429);postId=id;
  let mediaId:string|null=null;
  const queries=[];
  if(attachment&&user){mediaId=crypto.randomUUID();const key=`broadcast/${id}/${mediaId}`;await putMedia(key, attachment, type!, user);objectKey=key;queries.push(d.prepare('INSERT INTO media(id,user,key,name,type,kind,size,consent,created) VALUES(?,?,?,?,?,?,?,?,?)').bind(mediaId,user,objectKey,attachment.name.slice(0,150),type!,'greeting',attachment.size,1,now));}
  queries.push(d.prepare("UPDATE broadcast_posts SET state='saved',media_id=? WHERE id=?").bind(mediaId,id));await d.batch(queries);objectKey=undefined;postId=undefined;
  const delivery=kind==='postcard'?await deliverPostcard(id):'editor';return Response.json({saved:true,id,delivery},{headers:{'Cache-Control':'no-store'}});
 }catch(e){if(objectKey)await deleteMedia(objectKey).catch(()=>{});if(postId)await db().prepare("DELETE FROM broadcast_posts WHERE id=? AND state='saving'").bind(postId).run().catch(()=>{});return responseError(e)}
}

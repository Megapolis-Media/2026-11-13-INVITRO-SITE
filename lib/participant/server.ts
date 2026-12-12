import type {Participant} from './client';
import {gameProgress,requiredIds} from '../games/catalog';
import {hasCompletedBothGames} from '../games/types';
import {env} from 'cloudflare:workers';
import {studioAuthorization} from '@/lib/event/studio-authorization';
import type {MailSettings} from '@/lib/mail/transport';
export const settings=()=>env as unknown as MailSettings&{DB:D1Database,MEDIA:R2Bucket,STUDIO_ACCESS_TOKEN?:string,STUDIO_LOGIN?:string,STUDIO_PASSWORD?:string};
export function hasStudioAccess(req:Request) {
  const {STUDIO_ACCESS_TOKEN,STUDIO_LOGIN,STUDIO_PASSWORD}=settings();
  const actual=req.headers.get('authorization');
  if (STUDIO_ACCESS_TOKEN && (actual === studioAuthorization(STUDIO_ACCESS_TOKEN) ||
      actual === `Bearer ${STUDIO_ACCESS_TOKEN}`)) return true;
  if (!STUDIO_PASSWORD) return false;
  return actual === studioAuthorization(STUDIO_PASSWORD) ||
    Boolean(STUDIO_LOGIN && actual === studioAuthorization(STUDIO_PASSWORD, STUDIO_LOGIN));
}
export function db(){const d=settings().DB;if(!d)throw new Error('Сервис временно недоступен. Попробуйте позже.');return d}
export const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(b=>b.toString(16).padStart(2,'0')).join('');
export const token=()=>crypto.randomUUID()+crypto.randomUUID();
export const fail=(message:string,status=400)=>Object.assign(new Error(message),{status});
export async function identity(req:Request){const raw=req.headers.get('cookie')?.match(/(?:^|; )invitro_session=([^;]+)/)?.[1];if(!raw)throw fail('Войдите в кабинет по коду из письма.',401);const s=await db().prepare('SELECT user FROM sessions WHERE hash=? AND expires>?').bind(await hash(raw),Date.now()).first<{user:string}>();if(!s)throw fail('Сессия завершена. Войдите ещё раз.',401);return s.user}
export function sameOrigin(req:Request){if(req.headers.get('origin')!==new URL(req.url).origin)throw fail('Недопустимый источник запроса.',403)}
export const ticketNumber=(id:number)=>`${Math.floor((id-1)/1000)+1}-${String((id-1)%1000).padStart(3,'0')}`;
export async function account(user:string):Promise<Participant>{const d=db(),p=await d.prepare('SELECT id,email,first,last,position,agglomeration,seconds FROM participants WHERE id=?').bind(user).first<any>();if(!p)throw fail('Кабинет не найден.',404);const [t,a,m]=await Promise.all([d.prepare("SELECT id,kind,created FROM tickets WHERE user=? ORDER BY CASE kind WHEN 'registration' THEN 0 ELSE 1 END,id").bind(user).all<any>(),d.prepare('SELECT game,question FROM game_completions WHERE user=?').bind(user).all<any>(),d.prepare('SELECT id,name,type,kind,size FROM media WHERE user=? ORDER BY created DESC').bind(user).all<any>()]);return{...p,name:[p.first,p.last].filter(Boolean).join(' '),number:t.results[0]?ticketNumber(t.results[0].id):'',tickets:t.results.map(v=>({...v,number:ticketNumber(v.id)})),gameProgress:gameProgress(a.results),media:m.results}}
export async function lotteryConfig(){return await db().prepare('SELECT open,groups FROM lottery_settings WHERE id=1').first<{open:number,groups:number}>()||{open:0,groups:13}}
// Choose and claim the number in one SQLite write. Old tickets keep their original IDs.
export const issue=(user:string,kind:'registration'|'activity')=>db().prepare(`WITH RECURSIVE
 digits(d) AS (VALUES (1),(2),(3),(4),(5),(6),(7),(8),(9)),
 config AS (SELECT COALESCE((SELECT groups FROM lottery_settings WHERE id=1),13) AS groups),
 groups(g) AS (SELECT 1 UNION ALL SELECT g+1 FROM groups,config WHERE g<config.groups),
 unavailable(id) AS (SELECT id FROM tickets UNION ALL SELECT id FROM cancelled_tickets),
 used(g,used_count) AS (
  SELECT (id-1)/1000+1,COUNT(*) FROM unavailable
  WHERE id>0 AND (id-1)%10<>0 AND (id-1)/10%10<>0 AND (id-1)/100%10<>0
  GROUP BY (id-1)/1000+1
 ),
 free(g,slots) AS (
  SELECT g,729-COALESCE(used_count,0) FROM groups LEFT JOIN used USING(g)
 ),
 candidates(id) AS (
  SELECT ((SELECT MIN(g) FROM free WHERE slots>0)-1)*1000+a.d*100+b.d*10+c.d+1
  FROM digits a CROSS JOIN digits b CROSS JOIN digits c
 ),
 allocation AS (
  SELECT id FROM candidates WHERE id IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM tickets WHERE tickets.id=candidates.id)
  AND NOT EXISTS(SELECT 1 FROM cancelled_tickets WHERE cancelled_tickets.id=candidates.id)
  AND (id<>112 OR EXISTS(SELECT 1 FROM tickets) OR EXISTS(SELECT 1 FROM cancelled_tickets))
  ORDER BY RANDOM() LIMIT 1
 )
INSERT INTO tickets(id,user,kind,created)
SELECT id,?,?,? FROM allocation
WHERE NOT EXISTS(SELECT 1 FROM tickets WHERE user=? AND kind=?)
AND EXISTS(SELECT 1 FROM participants WHERE id=? AND first<>'' AND last<>'' AND agglomeration<>'')
AND ((?='registration' AND COALESCE((SELECT open FROM lottery_settings WHERE id=1),0)=1 AND (SELECT SUM(slots) FROM free) >= 2 + (SELECT COUNT(*) FROM tickets WHERE kind='registration') - (SELECT COUNT(*) FROM tickets WHERE kind='activity'))
OR (?='activity' AND EXISTS(SELECT 1 FROM tickets WHERE user=? AND kind='registration') AND 2 = (
 SELECT COUNT(*) FROM (
 SELECT required.key FROM json_each(?) required
 JOIN json_each(required.value) task
 LEFT JOIN game_completions c ON c.user=? AND c.game=required.key AND c.question=task.value
 WHERE required.key IN ('yak','pelsh')
 GROUP BY required.key HAVING COUNT(c.question)=COUNT(*)
 )
)))`).bind(user,kind,Date.now(),user,kind,user,kind,kind,user,JSON.stringify(requiredIds),user);
export const queueMail=(user:string)=>db().prepare("INSERT INTO ticket_mail(ticket) SELECT id FROM tickets WHERE user=? AND NOT EXISTS(SELECT 1 FROM ticket_mail WHERE ticket=tickets.id)").bind(user);
export function responseError(e:unknown){const err=e as Error&{status?:number};console.error('Participant request failed:',err.status||500,err.status?err.message:'storage or upstream failure');return Response.json({error:err.status?err.message:'Не удалось сохранить изменения. Данные формы оставлены — попробуйте ещё раз.'},{status:err.status||503,headers:{'Cache-Control':'no-store'}})}

// Award a pending ticket when a returning participant has completed both games.
export async function accountWithReward(user:string) {
 const profile=await account(user);
 if (!profile.tickets.length || profile.tickets.some(t=>t.kind==='activity')) return profile;
 if (!hasCompletedBothGames(profile.gameProgress)) return profile;
 await db().batch([issue(user,'activity'),queueMail(user)]);
 return account(user);
}

export async function ticketCounts(groups:number) {
 const validSlot="id BETWEEN 1 AND ? AND (id-1)%10<>0 AND (id-1)/10%10<>0 AND (id-1)/100%10<>0";
 const counts=await db().prepare(`
  SELECT COUNT(*) AS tickets, COUNT(CASE WHEN kind='registration' THEN 1 END) AS participants,
         COUNT(CASE WHEN NOT (${validSlot}) THEN 1 END) AS legacy,
         (SELECT COUNT(*) FROM cancelled_tickets WHERE ${validSlot}) AS retired
  FROM tickets`).bind(groups*1000,groups*1000).first<{tickets:number;participants:number;legacy:number;retired:number}>();
 if(!counts)throw new Error('Не удалось получить статистику билетов.');
 const totalTickets=groups*729-counts.retired+counts.legacy;
 return {...counts,totalTickets,totalParticipants:Math.floor(totalTickets/2)};
}

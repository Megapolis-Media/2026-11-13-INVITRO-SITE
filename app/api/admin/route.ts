import {db,settings,fail,sameOrigin,lotteryConfig,ticketCounts,responseError} from '@/lib/participant/server';
import {registrationMailConfigured} from '@/lib/mail/transport';
import {authorize} from '@/lib/event/server';
import {deliverTicket} from '@/lib/participant/ticket-mail';
export const dynamic='force-dynamic';
async function report(){
 const config=await lotteryConfig();
 const counts=await ticketCounts(config.groups);
 const mail=await db().prepare('SELECT state,COUNT(*) AS count FROM ticket_mail GROUP BY state').all();
 return {config,counts,mail,mailReady:registrationMailConfigured(settings())};
}
export async function GET(req:Request){try{authorize(req);return Response.json(await report(),{headers:{'Cache-Control':'no-store'}})}catch(e){return responseError(e)}}
export async function POST(req:Request){try{sameOrigin(req);authorize(req);const b=await req.json() as {action:string,open:boolean,groups:number};if(b.action==='retryMail'){const rows=await db().prepare("SELECT ticket FROM ticket_mail WHERE state='pending' OR (state='sending' AND attempted<?) ORDER BY attempted LIMIT 20").bind(Date.now()-120000).all<{ticket:number}>();await Promise.all(rows.results.map(r=>deliverTicket(r.ticket)));return Response.json(await report())}
if(b.action!=='settings'||typeof b.open!=='boolean'||!Number.isInteger(b.groups)||b.groups<13||b.groups>99)throw fail('Укажите от 13 до 99 групп.');const old=await lotteryConfig();if(b.groups<old.groups)throw fail('Уменьшать ёмкость после настройки нельзя.');const cfg=settings();if(b.open&&!registrationMailConfigured(cfg))throw fail('Сначала настройте почтовый сервис, адрес отправителя и секрет для кодов входа.');await db().prepare('INSERT INTO lottery_settings(id,open,groups,updated) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET open=excluded.open,groups=excluded.groups,updated=excluded.updated').bind(b.open?1:0,b.groups,Date.now()).run();return Response.json(await report())}catch(e){return responseError(e)}}

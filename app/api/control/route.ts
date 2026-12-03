import {exactTicketId} from '@/lib/event/drawn-ticket';
import {authorize,state,validate,verifiedWinners,lookup,matchingTickets,signature} from '@/lib/event/server';
import {db,sameOrigin,responseError,fail,ticketNumber} from '@/lib/participant/server';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{authorize(req);const u=new URL(req.url);const drawn=u.searchParams.get('drawn');
const round=u.searchParams.get('round');
if(round!==null){
 const id=exactTicketId(round);
 if(id===null||!/^[1-9]{3}$/.test(String((id-1)%1000)))throw fail('Введите группу и три цифры от 1 до 9, например 12-746.');
 const {results}=await db().prepare(`SELECT t.id,p.first,p.last,p.agglomeration FROM tickets t
  JOIN participants p ON p.id=t.user WHERE (t.id-1)%10=? ORDER BY t.id`).bind((id-1)%10)
  .all<{id:number;first:string;last:string;agglomeration:string}>();
 const matches=results.map(row=>({number:ticketNumber(row.id),name:[row.first,row.last].join(' '),agglomeration:row.agglomeration}));
 return Response.json({matches},{headers:{'Cache-Control':'no-store'}});
}
if(drawn!==null){
 const matches=await matchingTickets(drawn);
 return Response.json({matches:matches.map(ticket=>({...ticket,number:ticketNumber(ticket.id)}))},{headers:{'Cache-Control':'no-store'}});
}
if(u.searchParams.has('ticket')){const id=exactTicketId(u.searchParams.get('ticket')!);if(id===null)throw fail('Формат билета: 1-111');const p=await lookup(id);return Response.json({...p,number:ticketNumber(p.id)},{headers:{'Cache-Control':'no-store'}})}const s=await state();const audit=await db().prepare('SELECT action,created,revision FROM event_audit ORDER BY created DESC LIMIT 20').all();return Response.json({...s,audit:audit.results},{headers:{'Cache-Control':'no-store'}})}catch(e){return responseError(e)}}
export async function POST(req:Request){try{sameOrigin(req);authorize(req);const b:any=await req.json();if(b.action==='overlayLink'){const expires=Date.now()+12*3600000;return Response.json({url:`${new URL(req.url).origin}/overlay?expires=${expires}&sig=${await signature(`overlay:${expires}`)}`})}if(b.action==='overlay'){if(typeof b.visible!=='boolean')throw fail('Выберите показать или скрыть.');if(b.visible)await lookup(b.ticket);await db().prepare('INSERT INTO overlay_state(id,ticket,visible,revision,updated) VALUES(1,?,?,1,?) ON CONFLICT(id) DO UPDATE SET ticket=excluded.ticket,visible=excluded.visible,revision=overlay_state.revision+1,updated=excluded.updated').bind(b.ticket||null,b.visible?1:0,Date.now()).run();return Response.json({ok:true})}if(!['save','publish'].includes(b.action))throw fail('Неизвестное действие.');const c=await verifiedWinners(validate(b.config)),s=await state();if(b.revision!==s.revision)throw fail('Другой редактор сохранил изменения. Обновите пульт перед сохранением.',409);const published=b.action==='publish'?c:s.published;const result=await db().prepare('INSERT INTO event_control(id,draft,published,revision,updated) VALUES(1,?,?,1,?) ON CONFLICT(id) DO UPDATE SET draft=excluded.draft,published=excluded.published,revision=event_control.revision+1,updated=excluded.updated WHERE event_control.revision=?').bind(JSON.stringify(c),JSON.stringify(published),Date.now(),s.revision).run();if(!result.meta.changes)throw fail('Конфликт редактирования. Обновите пульт.',409);await db().prepare('INSERT INTO event_audit(id,action,created,revision) VALUES(?,?,?,?)').bind(crypto.randomUUID(),b.action==='publish'?'Опубликованы настройки сайта':'Сохранён черновик',Date.now(),s.revision+1).run();return Response.json(await state())}catch(e){return responseError(e)}}

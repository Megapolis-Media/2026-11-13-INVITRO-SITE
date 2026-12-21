import {forwardParticipation} from '@/lib/participant/forward';
import {authorize} from '@/lib/event/server';
import {exactTicketId,parseRound} from '@/lib/event/drawn-ticket';
import {db,fail,responseError,ticketNumber} from '@/lib/participant/server';
export const dynamic='force-dynamic';

export async function GET(req:Request){
 try{
  authorize(req);
  const forwarded=await forwardParticipation(req);
  if(forwarded)return forwarded;
  const params=new URL(req.url).searchParams;
  const round=params.get('round');
  if(round!==null){
   const parsed=parseRound(round);
   if(!parsed)throw fail('Введите группу и три цифры от 1 до 9, например 12-746.');
   // All three prize categories share the last digit. Keep contacts out of the public draw service.
   const {results}=await db().prepare(`
    SELECT t.id,p.first,p.last,p.email,p.agglomeration
    FROM tickets t JOIN participants p ON p.id=t.user
    WHERE (t.id-1)%10=? ORDER BY t.id
   `).bind(parsed.digit).all<{id:number;first:string;last:string;email:string;agglomeration:string}>();
   return Response.json({rows:results.map(({id,...contact})=>({...contact,number:ticketNumber(id)}))},
    {headers:{'Cache-Control':'no-store'}});
  }
  const after=Number(params.get('after')||0);
  if(!Number.isSafeInteger(after)||after<0)throw fail('Проверьте позицию в реестре.');
  const q=(params.get('q')||'').trim().slice(0,100);
  const pattern='%'+q+'%';
  const suffix=/^\d{3}$/.test(q)?Number(q):null;
  const rows=await db().prepare(`
   SELECT t.id,t.kind,t.created,p.id AS participant,p.first,p.last,p.email,p.agglomeration
   FROM tickets t JOIN participants p ON p.id=t.user
   WHERE t.id>? AND (t.id=? OR (t.id-1)%1000=? OR p.email LIKE ? OR p.first LIKE ? OR p.last LIKE ?)
   ORDER BY t.id LIMIT 250
  `).bind(after,exactTicketId(q),suffix,pattern,pattern,pattern).all<any>();
  return Response.json({rows:rows.results.map(r=>({...r,number:ticketNumber(r.id)})),next:rows.results.length===250?rows.results[249].id:null},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return responseError(e)}
}

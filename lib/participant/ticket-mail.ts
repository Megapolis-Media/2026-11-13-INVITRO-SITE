import {db,settings,ticketNumber} from './server';
import {standaloneTicket} from '../ticket-standalone';
import {mailConfigured,sendMail,Undeliverable} from '../mail/transport';
import {ticketMail} from '../mail/templates';
import {recordOperation} from '../observability.mjs';
export function ticketSVG(id:number,name:string,earned=false,showBroadcastDetails=true){return standaloneTicket(ticketNumber(id),name,earned,'',showBroadcastDetails)}
export async function deliverTicket(id:number){const cfg=settings();if(!mailConfigured(cfg))return 'pending';const now=Date.now();const claimed=await db().prepare("UPDATE ticket_mail SET state='sending',attempted=? WHERE ticket=? AND (state='pending' OR (state='sending' AND attempted<?)) RETURNING generation").bind(now,id,now-120000).first<{generation:number}>();if(!claimed)return 'unchanged';
try{const t=await db().prepare('SELECT p.email,p.first,p.last,t.kind FROM tickets t JOIN participants p ON p.id=t.user WHERE t.id=?').bind(id).first<{email:string,first:string,last:string,kind:string}>();if(!t)throw Error('Missing owner');const svg=ticketSVG(id,t.first+' '+t.last,t.kind==='activity',false),bytes=new TextEncoder().encode(svg);let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
await sendMail(cfg,{...ticketMail(t.email,t.first,ticketNumber(id)),attempted:now,idempotencyKey:`ticket-${id}-${claimed.generation}`,attachments:[{filename:`INVITRO-ticket-${id}.svg`,content:btoa(binary),contentType:'image/svg+xml'}]});
 }catch(error){
  const terminal=error instanceof Undeliverable;
  const state=terminal?'undelivered':'pending';
  await db().prepare("UPDATE ticket_mail SET state=? WHERE ticket=? AND generation=? AND attempted=? AND state='sending'").bind(state,id,claimed.generation,now).run();
  recordOperation('ticket_mail',terminal?'undelivered':'failed');
  return state;
 }
 await db().prepare("UPDATE ticket_mail SET state='sent' WHERE ticket=? AND generation=? AND attempted=? AND state='sending'").bind(id,claimed.generation,now).run();
 recordOperation('ticket_mail','accepted');
 return 'sent';
}
export async function deliverUserTickets(user:string){const rows=await db().prepare("SELECT t.id FROM tickets t JOIN ticket_mail m ON m.ticket=t.id WHERE t.user=? AND m.state IN ('pending','sending') AND m.attempted<?").bind(user,Date.now()-60000).all<{id:number}>();return Promise.all(rows.results.map(t=>deliverTicket(t.id)))}

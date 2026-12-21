import {settings,db} from '@/lib/participant/server';
import {mailConfigured,sendMail,Undeliverable} from '@/lib/mail/transport';
import {postcardMail} from '@/lib/mail/postcard';
import {postcards} from './catalog';
import {recordOperation} from '../observability.mjs';
/** Persist first; mail success is only claimed after the transport accepts it. */
export async function deliverPostcard(id:string){
 const cfg=settings(),d=db();
 if(!mailConfigured(cfg))return 'queued';
 const p=await d.prepare("UPDATE broadcast_posts SET delivery='sending',attempted=? WHERE id=? AND kind='postcard' AND state='saved' AND (delivery='queued' OR (delivery='sending' AND attempted<?)) RETURNING *").bind(Date.now(),id,Date.now()-60000).first<any>();
 if(!p)return (await d.prepare('SELECT delivery FROM broadcast_posts WHERE id=?').bind(id).first<{delivery:string}>())?.delivery||'queued';
 let prepared = false;
 try{
  const art=postcards.find(t=>t.id===p.template)!;
  const message=postcardMail({to:p.recipient_email,recipient:p.recipient,body:p.body,sender:p.sender_name,position:p.position},art,p.id);
  prepared = true;
  await sendMail(cfg,{...message,attempted:Number(p.attempted),idempotencyKey:'postcard-'+p.id});
 }catch(error){
  if (!prepared) console.warn(JSON.stringify({
   event: 'mail_delivery_failed', stage: 'postcard_mail', reason: 'postcard_prepare',
  }));
  const terminal=error instanceof Undeliverable;
  const delivery=terminal?'undelivered':'queued';
  await d.prepare("UPDATE broadcast_posts SET delivery=? WHERE id=? AND attempted=? AND delivery='sending'").bind(delivery,id,p.attempted).run();
  recordOperation('postcard_mail',terminal?'undelivered':'failed');
  return delivery;
 }
 await d.prepare("UPDATE broadcast_posts SET delivery='sent' WHERE id=? AND attempted=? AND delivery='sending'").bind(id,p.attempted).run();
 recordOperation('postcard_mail','accepted');
 return 'sent';
}

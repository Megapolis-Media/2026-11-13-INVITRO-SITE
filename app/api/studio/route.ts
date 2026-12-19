import {forwardMedia} from '@/lib/participant/forward-media';
import {forwardBroadcast} from '@/lib/broadcast/forward';
import {settings,db,responseError,fail,sameOrigin,hasStudioAccess} from '@/lib/participant/server';
import {mailConfigured} from '@/lib/mail/transport';
import {deliverPostcard} from '@/lib/broadcast/server';
import {inbox} from './inbox';
export const dynamic='force-dynamic';
export async function GET(req: Request) {
 try {
 const cfg = settings();
 if (!hasStudioAccess(req)) throw fail('Требуется доступ команды эфира.', 403);
 const params = new URL(req.url).searchParams;
 const id = params.get('media');
 if (id) {
   const media = await forwardMedia(req, '/studio', id);
   if (media) return media;
   const record = await db().prepare('SELECT key,type FROM media WHERE id=? AND consent=1')
     .bind(id).first<{ key: string; type: string }>();
   if (!record) throw fail('Материал не найден.', 404);
   const object = await cfg.MEDIA.get(record.key);
   if (!object) throw fail('Материал не найден.', 404);
   return new Response(object.body, { headers: {
     'Content-Type': record.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
   } });
 }
 const forwarded=await forwardBroadcast(req,'/api/studio');if(forwarded)return forwarded;
 if(params.has('section'))return Response.json({...await inbox(params),mailReady:mailConfigured(cfg)},{headers:{'Cache-Control':'no-store'}});
 const [people,files,messages,posts]=await Promise.all([db().prepare('SELECT id,first,last,agglomeration,position FROM participants WHERE first<>?').bind('').all(),db().prepare('SELECT id,user,name,type,kind FROM media WHERE consent=1 ORDER BY created DESC LIMIT 500').all(),db().prepare('SELECT * FROM messages ORDER BY created DESC LIMIT 500').all(),db().prepare("SELECT id,kind,sender_name,position,agglomeration,recipient,recipient_email,CASE WHEN kind='postcard' THEN NULL ELSE body END AS body,CASE WHEN kind='postcard' THEN NULL ELSE template END AS template,track,delivery,media_id,created FROM broadcast_posts WHERE state='saved' ORDER BY created DESC LIMIT 500").all()]);return Response.json({people:people.results,files:files.results,messages:messages.results,posts:posts.results,mailReady:mailConfigured(cfg)},{headers:{'Cache-Control':'no-store'}})}catch(e){return responseError(e)}}

export async function POST(req:Request){try{sameOrigin(req);if(!hasStudioAccess(req))throw fail('Требуется доступ команды эфира.',403);const b=await req.json() as {id:string};if(typeof b?.id!=='string'||!b.id||b.id.length>50)throw fail('Выберите открытку.');const forwarded=await forwardBroadcast(req,'/api/studio',{id:b.id});if(forwarded)return forwarded;const delivery=await deliverPostcard(b.id);return Response.json({delivery},{headers:{'Cache-Control':'no-store'}})}catch(e){return responseError(e)}}

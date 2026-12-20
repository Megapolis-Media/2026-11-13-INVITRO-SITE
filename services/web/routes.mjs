import { env } from './environment.mjs';
import { forwardSupport } from '../../lib/support/forward.ts';
import { forwardBroadcast, broadcastFields } from '../../lib/broadcast/forward.ts';
import { forwardEvent } from '../../lib/event/forward.ts';
import { forwardMedia } from '../../lib/participant/forward-media.ts';
import { forwardParticipation } from '../../lib/participant/forward.ts';
import { isParticipationRead, isParticipationAction } from '../../lib/participant/service-contract.ts';
import { participantFileLimit, readUploadForm } from '../../lib/participant/media.ts';
import { allowed, cacheHeaders } from '../../lib/autodj/inbox.ts';
import { fail, sameOrigin } from '../../lib/participant/context.ts';

const reads = new Set(['/api/event','/api/lottery/stats','/api/metrika']);
const methods = new Map([
  ['/api/participant',['GET','POST']], ['/api/games',['GET','POST']], ['/api/admin',['GET','POST']],
  ['/api/control/export',['GET']], ['/api/control/reset-registration',['POST']],
  ['/api/admin/metrika',['GET','POST']], ['/api/control',['GET','POST']], ['/api/overlay',['GET']],
  ['/api/studio',['GET','POST']], ['/api/messages',['POST']], ['/api/control/upload',['POST']],
  ['/api/autodj/v1/inbox',['GET']], ['/.well-known/support-bridge.json',['GET']],
]);
let autoRequests = [];
let forms = 0;

export function routeName(path) {
  if (reads.has(path) || methods.has(path)) return path;
  if (path.startsWith('/support-api/')) return '/support-api';
  if (/^\/api\/event\/media\/[a-f0-9-]{36}$/.test(path)) return '/api/event/media';
}

async function parse(request, limit) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw fail('Ожидается запрос JSON.',415);
  }
  const chunks = [];
  let size = 0;
  if (!request.body) throw fail('Проверьте данные запроса.');
  for await (const chunk of request.body.values({preventCancel:true})) {
    size += chunk.length;
    if (size > limit) throw fail('Слишком большой запрос.',413);
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw fail('Проверьте данные запроса.');
}

async function messages(request) {
  if (forms >= 2) throw fail('Сервис заявок занят. Повторите отправку позже.',503);
  forms++;
  try {
    const form = await readUploadForm(request, participantFileLimit, 'Максимальный размер файла — 25 МиБ.')
      .catch(error => { throw error.status ? error : fail('Проверьте поля формы.'); });
    const file = form.get('file');
    return file instanceof File && file.size
      ? await forwardMedia(request, '/greeting', undefined, form)
      : await forwardBroadcast(request, '/api/messages', broadcastFields(form));
  } finally { forms--; }
}

async function autoDJ(request) {
  if (!await allowed(request.headers.get('authorization'),env.AUTODJ_READ_TOKEN_SHA256)) {
    return Response.json({error:'unauthorized'},{status:401,headers:{...cacheHeaders,'WWW-Authenticate':'Bearer'}});
  }
  const now = performance.now();
  autoRequests = autoRequests.filter(at => now - at < 60000);
  if (autoRequests.length >= 12) return Response.json({error:'rate_limited'},{
    status:429,headers:{...cacheHeaders,'Retry-After':'60'},
  });
  autoRequests.push(now);
  return forwardBroadcast(request,'/api/autodj/v1/inbox');
}

export async function route(request, name) {
  const {method} = request;
  const url = new URL(request.url);
  const supported = methods.get(name) ?? (name === '/support-api' ? ['GET','POST'] : ['GET','HEAD']);
  if (!supported.includes(method)) return new Response(null,{status:405,headers:{Allow:supported.join(', ')}});
  if (method === 'POST') sameOrigin(request);
  if (reads.has(name)) return fetch(new URL(name,env.INVITRO_PUBLIC_READ_URL),{
    method, redirect:'error', signal:AbortSignal.timeout(4500),
  });
  if (name === '/.well-known/support-bridge.json') return forwardSupport(request);
  if (name === '/support-api') return forwardSupport(request,url.pathname.slice(name.length+1).split('/'));
  if (name === '/api/autodj/v1/inbox') return autoDJ(request);
  if (name === '/api/event/media') {
    if (method === 'HEAD') return new Response(null,{status:405, headers:{Allow:'GET'}});
    return forwardMedia(request,'/event',url.pathname.split('/').pop());
  }
  if (name === '/api/control/upload') return forwardMedia(request,'/editor');
  if (name === '/api/messages') return messages(request);
  const media = url.searchParams.get('media');
  if (name === '/api/studio' && method === 'GET' && media) return forwardMedia(request,'/studio',media);
  if (name === '/api/participant') {
    if (method === 'GET' && !isParticipationRead(url)) return forwardMedia(request,'/participant',media);
    if (method === 'POST' && request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      return forwardMedia(request,'/participant');
    }
  }
  const body = method === 'POST' ? await parse(request,name === '/api/control' ? 2097152 : 65536) : undefined;
  if (name === '/api/studio') return forwardBroadcast(request,name,body);
  if (name === '/api/participant' && body) {
    if (body.action === 'deleteMedia') {
      const removed = await forwardMedia(request,'/remove',body.id);
      if (removed.status !== 204) return removed;
      return forwardParticipation(request,{action:'mediaAccount'});
    }
    if (['contact','message'].includes(body.action)) return forwardBroadcast(request,name,body);
    if (!isParticipationAction(body.action)) throw fail('Неизвестное действие.');
  }
  if (['/api/admin/metrika','/api/control','/api/overlay'].includes(name)) return forwardEvent(request,name,body);
  return forwardParticipation(request,body);
}

import { env } from 'cloudflare:workers';
import { guestCookieName, supportCookieName } from './cookie';

const cookies = new Set(['invitro_session', guestCookieName, supportCookieName]);

function error(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

// No path means the independent .well-known domain proof endpoint.
export async function forwardSupport(request: Request, path?: string[]) {
  const { INVITRO_SUPPORT_SERVICE_URL: address, INVITRO_SUPPORT_SERVICE_TOKEN: token } = env as
    typeof env & { INVITRO_SUPPORT_SERVICE_URL?: string; INVITRO_SUPPORT_SERVICE_TOKEN?: string };
  if (!address) return;
  const unavailable = () => error(503, 'Чат поддержки временно недоступен. Попробуйте позже.');
  const url = URL.parse(address);
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      !token || !/^[a-f0-9]{64}$/.test(token)) return unavailable();

  const target = new URL(path ? '/v1/chat' : '/v1/proof', url.origin);
  const params = new URL(request.url).searchParams;
  for (const name of path ? ['before', 'after'] : ['challenge']) {
    const value = params.get(name);
    if (value !== null) target.searchParams.set(name, value);
  }
  const headers = new Headers({ 'X-Invitro-Service-Token': token });
  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method, headers, redirect: 'error', signal: AbortSignal.timeout(40_000),
  };
  if (path) {
    if (path.some(segment => !segment || segment.includes('/'))) return error(404, 'Маршрут не найден.');
    target.searchParams.set('path', path.join('/'));
    const origin = request.headers.get('origin');
    if ((request.method === 'POST' || origin !== null) && origin !== new URL(request.url).origin) {
      return error(403, 'Недопустимый источник запроса.');
    }
    if (origin) headers.set('Origin', origin);
    const client = request.headers.get('cf-connecting-ip');
    if (client) headers.set('CF-Connecting-IP', client);
    const cookie = (request.headers.get('cookie') || '').split(/;\s*/)
      .filter(pair => cookies.has(pair.split('=', 1)[0])).join('; ');
    if (cookie) headers.set('Cookie', cookie);
    if (request.method === 'POST') {
      headers.set('Content-Type', request.headers.get('content-type') ?? '');
      init.body = request.body;
      init.duplex = 'half';
    }
  }

  try {
    const result = await fetch(target, init);
    if (result.headers.get('content-type')?.startsWith('application/json') &&
        !result.headers.has('x-invitro-service-auth')) return result;
    await result.body?.cancel();
    if (result.status === 413) return error(413, 'Сообщение слишком большое.');
    if (result.status === 415) return error(415, 'Ожидается запрос JSON.');
    if (result.status === 400) return error(400, 'Проверьте данные запроса.');
    return unavailable();
  } catch {
    return unavailable();
  }
}

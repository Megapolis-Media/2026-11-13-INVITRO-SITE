import { settings } from './context';

type MediaPath = '/participant' | '/remove' | '/greeting' | '/editor' | '/studio' | '/event';

export async function forwardMedia(request: Request, path: MediaPath, id?: string, form?: FormData) {
  const { INVITRO_MEDIA_URL: address, INVITRO_MEDIA_TOKEN: token } = settings() as
    ReturnType<typeof settings> & { INVITRO_MEDIA_URL?: string; INVITRO_MEDIA_TOKEN?: string };
  if (!address) return;
  const unavailable = () => Response.json({ error: 'Сервис медиа временно недоступен. Попробуйте позже.' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  const base = URL.parse(address);
  if (!base || !['http:', 'https:'].includes(base.protocol) || base.username || base.password ||
      !token || !/^[a-f0-9]{64}$/.test(token)) return unavailable();
  const url = new URL(path, base.origin);
  const headers = new Headers({ 'X-Invitro-Service-Token': token });
  function copy(name: string) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (path === '/editor' || path === '/studio') copy('Authorization');
  else if (path !== '/event') {
    const session = request.headers.get('Cookie')?.match(/(?:^|;\s*)(invitro_session=[^;]+)/)?.[1];
    if (session) headers.set('Cookie', session);
    if (path === '/greeting') copy('CF-Connecting-IP');
  }
  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method, headers, redirect: 'error', signal: AbortSignal.timeout(90_000),
  };
  if (request.method === 'GET') {
    url.searchParams.set('media', id ?? '');
    copy('Range');
  } else {
    copy('Origin');
    if (path === '/remove') {
      headers.set('Content-Type', 'application/json');
      init.body = JSON.stringify({ id });
    } else if (form) init.body = form;
    else {
      copy('Content-Type');
      init.body = request.body;
      init.duplex = 'half';
    }
  }
  try {
    const response = await fetch(url, init);
    if (response.headers.get('x-invitro-service-auth') === 'rejected' || response.status === 503) {
      await response.body?.cancel();
      return unavailable();
    }
    return response;
  } catch {
    return unavailable();
  }
}

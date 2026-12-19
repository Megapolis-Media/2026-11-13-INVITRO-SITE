import { settings } from '@/lib/participant/context';

export async function forwardEvent(request: Request, path: '/api/control' | '/api/overlay' | '/api/admin/metrika', body?: unknown) {
  const { INVITRO_EVENT_URL: address, INVITRO_EVENT_TOKEN: token } = settings() as
    ReturnType<typeof settings> & { INVITRO_EVENT_URL?: string; INVITRO_EVENT_TOKEN?: string };
  if (!address) return;
  const unavailable = () => Response.json({ error: 'Сервис управления эфиром временно недоступен.' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const url = URL.parse(address);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      !token || !/^[a-f0-9]{64}$/.test(token)) return unavailable();

  url.pathname = path;
  url.search = request.method === 'GET' ? new URL(request.url).search : '';
  url.hash = '';
  const headers = new Headers({ 'X-Invitro-Service-Token': token });
  const authorization = request.headers.get('Authorization');
  if (path !== '/api/overlay' && authorization) headers.set('Authorization', authorization);
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
    headers.set('Origin', request.headers.get('Origin') ?? '');
  }
  try {
    const result = await fetch(url, {
      method: request.method, headers, redirect: 'error', signal: AbortSignal.timeout(20_000),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (result.headers.get('x-invitro-service-auth') === 'rejected') return unavailable();
    if (result.status === 413) return Response.json({ error: 'Настройки эфира превышают допустимый размер.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } });
    return result.headers.get('Content-Type')?.includes('application/json') ? result : unavailable();
  } catch {
    return unavailable();
  }
}

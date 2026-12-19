import { settings } from '@/lib/participant/context';

type Route = '/api/messages' | '/api/studio' | '/api/autodj/v1/inbox' | '/api/participant';

export async function forwardBroadcast(request: Request, path: Route, body?: unknown) {
  const { INVITRO_BROADCAST_URL: address, INVITRO_BROADCAST_TOKEN: token } = settings() as
    ReturnType<typeof settings> & { INVITRO_BROADCAST_URL?: string; INVITRO_BROADCAST_TOKEN?: string };
  if (!address) return;

  const unavailable = () => Response.json({
    error: path === '/api/autodj/v1/inbox' ? 'temporarily_unavailable'
      : 'Сервис заявок временно недоступен. Данные формы оставлены — попробуйте ещё раз.',
  }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  const url = URL.parse(address);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      !token || !/^[a-f0-9]{64}$/.test(token)) return unavailable();

  url.pathname = path;
  url.search = request.method === 'GET' ? new URL(request.url).search : '';
  url.hash = '';
  const headers = new Headers({ 'X-Invitro-Service-Token': token });
  const copy = (key: string) => {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  };
  if (path === '/api/studio') copy('Authorization');
  if (path === '/api/messages' || path === '/api/participant') {
    const session = request.headers.get('Cookie')?.match(/(?:^|;\s*)(invitro_session=[^;]+)/)?.[1];
    if (session) headers.set('Cookie', session);
    copy('CF-Connecting-IP');
  }
  if (body !== undefined) {
    copy('Origin');
    headers.set('Content-Type', 'application/json');
  }
  try {
    const result = await fetch(url, {
      method: request.method, headers, redirect: 'error', signal: AbortSignal.timeout(35_000),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (result.headers.get('x-invitro-service-auth') === 'rejected' || result.status >= 500) return unavailable();
    return result;
  } catch {
    return unavailable();
  }
}

// Send only fields read by the handler. Keep the distinction between absent and empty fields.
export function broadcastFields(form: FormData) {
  const fields: Record<string, string> = {};
  for (const key of ['id', 'kind', 'name', 'position', 'recipient', 'email', 'body', 'template',
    'track', 'agglomeration', 'consent', 'file']) {
    if (form.has(key)) fields[key] = String(form.get(key));
  }
  return fields;
}

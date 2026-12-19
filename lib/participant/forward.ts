import { settings } from './context';

export async function forwardParticipation(request: Request, body?: unknown): Promise<Response | undefined> {
  const { INVITRO_PARTICIPATION_URL: address, INVITRO_PARTICIPATION_TOKEN: token } = settings() as
    ReturnType<typeof settings> & { INVITRO_PARTICIPATION_URL?: string; INVITRO_PARTICIPATION_TOKEN?: string };
  if (!address) return;

  const unavailable = () => Response.json({
    error: 'Сервис участия временно недоступен. Данные формы оставлены — попробуйте ещё раз.',
  }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const target = URL.parse(address);
  if (!target || !['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
      !token || !/^[a-f0-9]{64}$/.test(token)) return unavailable();

  const path = new URL(request.url);
  const headers = new Headers({ 'X-Invitro-Service-Token': token });
  const operator = ['/api/control/reset-registration', '/api/control/export', '/api/admin'].includes(path.pathname);
  for (const name of operator ? ['Origin', 'Authorization'] : ['Origin', 'Cookie', 'CF-Connecting-IP']) {
    const value = request.headers.get(name);
    if (name === 'Cookie') {
      const session = value?.split(/;\s*/).filter(pair => /^(invitro_session|invitro_game)=/.test(pair)).join('; ');
      if (session) headers.set(name, session);
    } else if (value) headers.set(name, value);
  }
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  target.pathname = path.pathname;
  target.search = path.search;
  target.hash = '';
  try {
    const response = await fetch(target, {
      method: request.method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
      redirect: 'error',
    });
    return response.status === 401 && response.headers.get('x-invitro-service-auth') === 'rejected'
      ? unavailable() : response;
  } catch {
    return unavailable();
  }
}

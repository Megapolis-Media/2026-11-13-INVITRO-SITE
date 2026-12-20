import { db, fail, hash, identity, settings } from './context';

export type SessionProfile = {
  id: string;
  email: string;
  first: string;
  last: string;
  position: string;
  agglomeration: string;
};

function isProfile(value: unknown): value is SessionProfile {
  return Boolean(value && typeof value === 'object' &&
    ['id', 'email', 'first', 'last', 'position', 'agglomeration'].every(
      field => typeof (value as Record<string, unknown>)[field] === 'string',
    ));
}

export async function sessionProfile(request: Request): Promise<SessionProfile> {
  const config = settings() as ReturnType<typeof settings> & {
    INVITRO_IDENTITY_SERVICE_URL?: string;
    INVITRO_IDENTITY_SERVICE_TOKEN?: string;
  };
  if (!config.INVITRO_IDENTITY_SERVICE_URL) {
    const user = await identity(request);
    const profile = await db().prepare('SELECT id,email,first,last,position,agglomeration FROM participants WHERE id=?')
      .bind(user).first<SessionProfile>();
    if (!profile) throw fail('Кабинет не найден.', 404);
    return profile;
  }

  const raw = request.headers.get('cookie')?.match(/(?:^|;\s*)invitro_session=([^;]+)/)?.[1];
  if (!raw) throw fail('Войдите в кабинет по коду из письма.', 401);
  const unavailable = () => fail('Сервис входа временно недоступен. Попробуйте позже.', 503);
  const token = config.INVITRO_IDENTITY_SERVICE_TOKEN;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw unavailable();
  const target = URL.parse(config.INVITRO_IDENTITY_SERVICE_URL);
  if (!target || !['http:', 'https:'].includes(target.protocol) || target.username || target.password) throw unavailable();
  const response = await fetch(new URL('/v1/session/profile', target), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
    body: await hash(raw),
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  }).catch(() => { throw unavailable(); });
  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 404 && payload && typeof payload === 'object' &&
      'code' in payload && payload.code === 'session_invalid') throw fail('Сессия завершена. Войдите ещё раз.', 401);
  if (response.status !== 200 || !isProfile(payload)) throw unavailable();
  return payload;
}

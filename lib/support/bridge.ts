import { env } from 'cloudflare:workers';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { db, fail, sameOrigin } from '@/lib/participant/context';
import { sessionProfile, type SessionProfile } from '@/lib/participant/session-profile';
import { message, messagePage, newMessage, newTicket, recoveryCode, recoveryDetails, ticket, ticketPage } from './contract';
import { guestCookieName, supportCookieName, supportCookieAttributes } from './cookie';

const tokenPattern = /^[A-Za-z0-9_-]{20,512}$/;
const browserVisitor = z.object({
  id: z.number().int().positive().safe(),
  kind: z.enum(['guest', 'account']),
  name: z.string().max(120),
});
const upstreamSession = z.object({ visitorToken: z.string().regex(tokenPattern), visitor: browserVisitor });
const guestSessionResponse = upstreamSession.extend({ visitor: browserVisitor.extend({ kind: z.literal('guest') }) });
const accountSessionResponse = upstreamSession.extend({ visitor: browserVisitor.extend({ kind: z.literal('account') }) });
const guestContact = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().max(254).email() }).strict();
const recovery = z.object({ recoveryCode }).strict();
const noPayload = z.object({}).strict();
const createdTicket = z.object({ ticket, messages: z.array(message).max(100) });
const sentMessage = z.object({ message });
const guestCookieAge = 31_536_000;

type Consume = (client: string, maximum: number) => Promise<boolean>;

export function supportConfig(consume?: Consume) {
  const key = env.INVITRO_SUPPORT_API_KEY?.trim() ?? '';
  const unavailable = () => fail('Чат поддержки пока недоступен. Попробуйте позже.', 503);
  if (!tokenPattern.test(key)) throw unavailable();

  try {
    const base = new URL(env.INVITRO_SUPPORT_API_URL || 'https://help.megapolis.media/websites/api/v1');
    const site = new URL(env.INVITRO_SUPPORT_SITE_ORIGIN || 'https://invitrotv.ru');
    for (const url of [base, site]) {
      const local = env.INVITRO_SUPPORT_LOCAL_TEST === '1' && url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) throw unavailable();
    }
    if (site.pathname !== '/' || !/\/api\/v1\/?$/.test(base.pathname)) throw unavailable();
    return { key, consume, url: base.href.replace(/\/$/, ''), origin: site.origin };
  } catch {
    throw unavailable();
  }
}

type SupportConfig = ReturnType<typeof supportConfig>;

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function errorResponse(error: unknown) {
  if (error instanceof Error && 'status' in error && typeof error.status === 'number') {
    const code = 'code' in error && typeof error.code === 'string' ? { code: error.code } : {};
    return json({ error: error.message, ...code }, error.status);
  }
  return json({ error: 'Чат поддержки временно недоступен. Попробуйте позже.' }, 503);
}

async function boundedJson(source: Request | Response, maximumBytes: number): Promise<unknown> {
  if (Number(source.headers.get('content-length')) > maximumBytes) throw new RangeError('Body too large');
  const reader = source.body?.getReader();
  if (!reader) throw new SyntaxError('Body required');
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes += value.byteLength;
      if (bytes > maximumBytes) {
        void reader.cancel().catch(() => {});
        throw new RangeError('Body too large');
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

async function input<T>(request: Request, schema: z.ZodType<T>, maximumBytes = 24 * 1024): Promise<T> {
  const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (type !== 'application/json') throw fail('Ожидается запрос JSON.', 415);
  let value: unknown;
  try {
    value = await boundedJson(request, maximumBytes);
  } catch (error) {
    if (error instanceof RangeError) throw fail('Сообщение слишком большое.', 413);
    throw fail('Проверьте данные запроса.');
  }
  const result = schema.safeParse(value);
  if (!result.success) throw fail('Проверьте тему и текст обращения.');
  return result.data;
}

class InvalidSupportSession extends Error {}

async function platform<T>(settings: SupportConfig, path: string, schema: z.ZodType<T>, session?: string, payload?: object): Promise<T> {
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(settings.url + path, {
      method: payload ? 'POST' : 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${settings.key}`,
        'X-Support-Origin': settings.origin,
        Accept: 'application/json',
        ...(session ? { 'X-Support-Session': session } : {}),
        ...(payload ? { 'Content-Type': 'application/json' } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (response.status >= 300 && response.status < 400) throw new Error('Support API redirect');
    data = await boundedJson(response, 1024 * 1024);
  } catch {
    throw fail('Не удалось связаться с поддержкой. Попробуйте позже.', 502);
  }
  if (!response.ok) {
    const code = z.object({ code: z.string() }).safeParse(data);
    if (code.success && code.data.code === 'INTEGRATION_UNAUTHORIZED') {
      throw Object.assign(fail('Настройки подключения поддержки требуют проверки.', 502), { code: code.data.code });
    }
    if (response.status === 401 && code.success && code.data.code === 'SESSION_INVALID') {
      throw new InvalidSupportSession();
    }
    if (response.status === 401 && code.success && code.data.code === 'RECOVERY_INVALID') {
      throw fail('Код неверный или истёк. Проверьте четыре символа и попробуйте снова.', 401);
    }
    if (response.status === 404 && session) throw fail('Обращение не найдено или недоступно.', 404);
    if (response.status === 409 && session) throw fail('Обращение закрыто или уже изменилось. Обновите переписку.', 409);
    if (response.status === 429) throw fail('Слишком много запросов. Попробуйте немного позже.', 429);
    throw fail('Чат поддержки временно недоступен. Попробуйте позже.', 502);
  }
  const result = schema.safeParse(data);
  if (!result.success) throw fail('Поддержка вернула неполный ответ. Попробуйте ещё раз.', 502);
  return result.data;
}

function sessionSignature(settings: SupportConfig, userId: string | null, token: string) {
  const identity = userId === null ? 'guest' : `account:${userId}`;
  return createHmac('sha256', settings.key).update(`invitro-support\n${settings.origin}\n${identity}\n${token}`).digest('hex');
}

function readSession(request: Request, userId: string | null) {
  const name = userId === null ? guestCookieName : supportCookieName;
  const cookie = request.headers.get('cookie')?.split(/;\s*/).find(value => value.startsWith(`${name}=`));
  const [token, signature, extra] = cookie?.slice(name.length + 1).split('.') ?? [];
  if (extra !== undefined || !token || !tokenPattern.test(token) || !signature || !/^[a-f0-9]{64}$/.test(signature)) return;
  return { token, signature };
}

function setSession(response: Response, settings: SupportConfig, userId: string | null, token: string) {
  const name = userId === null ? guestCookieName : supportCookieName;
  const expires = userId === null ? `; Max-Age=${guestCookieAge}` : '';
  response.headers.append('Set-Cookie', `${name}=${token}.${sessionSignature(settings, userId, token)}; ${supportCookieAttributes}${expires}`);
  return response;
}

async function optionalParticipant(request: Request) {
  try { return await sessionProfile(request); }
  catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 401) return null;
    throw error;
  }
}

async function accountSession(settings: SupportConfig, participant: SessionProfile, token?: string) {
  const name = [participant.first, participant.last].filter(Boolean).join(' ').trim().slice(0, 120) || 'Участник ИНВИТРО';
  const profile = { kind: 'account', name, email: participant.email, externalUserId: participant.id };
  try {
    return await platform(settings, '/sessions', accountSessionResponse, token, profile);
  } catch (error) {
    if (!token || !(error instanceof InvalidSupportSession)) throw error;
    return platform(settings, '/sessions', accountSessionResponse, undefined, profile);
  }
}

function requireGuestSession(): never {
  throw Object.assign(fail('Начните гостевой чат или восстановите переписку.', 401), { code: 'SUPPORT_SESSION_REQUIRED' });
}

async function guestRate(settings: SupportConfig, category: string, principal: string, maximum: number) {
  const now = Date.now();
  const client = createHmac('sha256', settings.key).update(`support-rate\n${category}\n${principal}`).digest('hex');
  if (settings.consume) {
    if (!await settings.consume(client, maximum)) throw fail('Слишком много попыток. Попробуйте через минуту.', 429);
    return;
  }
  const database = db();
  const [, update] = await database.batch([
    database.prepare('DELETE FROM support_guest_rate WHERE expires<=?').bind(now),
    database.prepare(`INSERT INTO support_guest_rate(client,attempts,expires) VALUES (?,1,?)
      ON CONFLICT(client) DO UPDATE SET attempts=support_guest_rate.attempts+1 WHERE support_guest_rate.attempts<? RETURNING attempts`).bind(client, now + 60_000, maximum),
  ]);
  if (!update.results.length) throw fail('Слишком много попыток. Попробуйте через минуту.', 429);
}

function resumeGuest(settings: SupportConfig, token: string) {
  return platform(settings, '/sessions/resume', guestSessionResponse, undefined, { token });
}

async function guestSession(request: Request, action: string, settings: SupportConfig, token?: string) {
  if (action === 'session/recovery-code') {
    await input(request, noPayload);
    if (!token) return requireGuestSession();
    await guestRate(settings, 'code', token, 12);
    return json(await platform(settings, '/sessions/recovery-code', recoveryDetails, token, {}));
  }

  const principal = request.headers.get('cf-connecting-ip') || 'unknown';
  if (action === 'session/recover') {
    const data = await input(request, recovery);
    await guestRate(settings, 'recover', principal, 12);
    const session = await platform(settings, '/sessions/recover', guestSessionResponse, undefined, data);
    return setSession(json({ visitor: session.visitor }), settings, null, session.visitorToken);
  }

  const profile = { kind: 'guest', ...(await input(request, guestContact)) };
  await guestRate(settings, 'start', principal, 12);
  let session;
  try {
    session = await platform(settings, '/sessions', guestSessionResponse, token, profile);
  } catch (error) {
    if (!token || !(error instanceof InvalidSupportSession)) throw error;
    session = await platform(settings, '/sessions', guestSessionResponse, undefined, profile);
  }
  return setSession(json({ visitor: session.visitor }), settings, null, session.visitorToken);
}

function cursor(params: URLSearchParams, name: string, minimum: number) {
  const value = params.get(name);
  if (value === null) return;
  if (!/^\d{1,15}$/.test(value) || Number(value) < minimum) throw fail('Некорректная страница переписки.');
  return value;
}

export async function handleSupport(request: Request, path: string[], consume?: Consume) {
  try {
    const url = new URL(request.url);
    const write = request.method === 'POST';
    if (write || request.headers.has('origin')) sameOrigin(request);
    const action = path.join('/');
    const isSession = action === 'session';
    const isGuestAction = write && ['session/recover', 'session/recovery-code'].includes(action);
    const isList = path.length === 1 && path[0] === 'tickets';
    const isMessages = path.length === 3 && path[0] === 'tickets' && /^[1-9]\d{0,14}$/.test(path[1]) && path[2] === 'messages';
    if (!isList && !isMessages && !isSession && !isGuestAction) return json({ error: 'Маршрут не найден.' }, 404);

    const settings = supportConfig(consume);
    const participant = await optionalParticipant(request);
    const userId = participant?.id ?? null;
    const cookie = readSession(request, userId);
    const stored = cookie && timingSafeEqual(Buffer.from(cookie.signature, 'hex'),
      Buffer.from(sessionSignature(settings, userId, cookie.token), 'hex')) ? cookie.token : undefined;
    if (isGuestAction && userId !== null) throw fail('История гостя открывается в сеансе без аккаунта.', 409);
    if (isSession && participant) {
      if (write) await input(request, guestContact.partial());
      const session = await accountSession(settings, participant, stored);
      const response = json({ visitor: session.visitor });
      return stored === session.visitorToken ? response : setSession(response, settings, userId, session.visitorToken);
    }
    let token = stored;
    let guest: z.infer<typeof guestSessionResponse>['visitor'] | undefined;
    if (userId === null && cookie && action !== 'session/recover' && (!stored || (isSession && !write))) {
      // Revalidate existing guest cookies after an integration key rotation.
      if (!stored) await guestRate(settings, 'start', request.headers.get('cf-connecting-ip') || 'unknown', 12);
      try {
        const resumed = await resumeGuest(settings, cookie.token);
        token = resumed.visitorToken;
        guest = resumed.visitor;
      } catch (error) {
        if (!isSession || !write || !(error instanceof InvalidSupportSession)) throw error;
      }
    }
    if (isSession && !write) {
      if (!guest || !token) return requireGuestSession();
      const response = json({ visitor: guest });
      return token === stored ? response : setSession(response, settings, null, token);
    }
    if (isSession || isGuestAction) return await guestSession(request, action, settings, token);
    let payload: object | undefined;
    if (write) payload = await input<object>(request, isList ? newTicket : newMessage, 80 * 1024);
    let resource = isList ? '/tickets' : `/tickets/${path[1]}/messages`;
    if (!write) {
      const search = new URLSearchParams({ limit: isList ? '20' : '50' });
      const name = isList ? 'before' : 'after';
      const value = cursor(url.searchParams, name, isList ? 1 : 0);
      if (value !== undefined) search.set(name, value);
      resource += '?' + search;
    }
    if (participant && !token) token = (await accountSession(settings, participant)).visitorToken;
    token ??= requireGuestSession();
    if (write && userId === null) await guestRate(settings, 'write', token, 20);
    const load = (session: string) => {
      if (isList) return write
        ? platform(settings, resource, createdTicket, session, payload)
        : platform(settings, resource, ticketPage, session);
      return write
        ? platform(settings, resource, sentMessage, session, payload)
        : platform(settings, resource, messagePage, session);
    };
    let result;
    try { result = await load(token); }
    catch (error) {
      if (!(error instanceof InvalidSupportSession) || !stored || !participant) throw error;
      token = (await accountSession(settings, participant)).visitorToken;
      result = await load(token);
    }

    const response = json({ ...result, kind: userId === null ? 'guest' : 'account' }, write ? 201 : 200);
    return token !== stored ? setSession(response, settings, userId, token) : response;
  } catch (error) {
    if (error instanceof InvalidSupportSession) return json({ error: 'Гостевая сессия или код восстановления недействительны.', code: 'SUPPORT_SESSION_REQUIRED' }, 401);
    return errorResponse(error);
  }
}

export function supportProof(request: Request) {
  try {
    const settings = supportConfig();
    const challenge = new URL(request.url).searchParams.get('challenge') ?? '';
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(challenge)) throw fail('Некорректный challenge.');
    const hash = createHash('sha256').update(settings.key).digest('hex');
    const proof = createHmac('sha256', hash).update(`${challenge}\n${settings.origin}`).digest('hex');
    return json({ protocol: 'support-websites', version: '1.0', origin: settings.origin, challenge,
      capabilities: ['identity', 'tickets', 'messages', 'polling', 'guest-recovery'], proof });
  } catch (error) {
    return errorResponse(error);
  }
}

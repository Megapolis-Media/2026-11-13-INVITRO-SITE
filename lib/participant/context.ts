import { env } from 'cloudflare:workers';
import type { MailSettings } from '@/lib/mail/transport';

type Settings = MailSettings & {
  DB: D1Database;
  MEDIA: R2Bucket;
  STUDIO_ACCESS_TOKEN?: string;
  STUDIO_LOGIN?: string;
  STUDIO_PASSWORD?: string;
};

export const settings = () => env as unknown as Settings;

export function db() {
  const database = settings().DB;
  if (!database) throw new Error('Сервис временно недоступен. Попробуйте позже.');
  return database;
}

export async function hash(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export const token = () => crypto.randomUUID() + crypto.randomUUID();
export const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });

export async function identity(req: Request) {
  const raw = req.headers.get('cookie')?.match(/(?:^|;\s*)invitro_session=([^;]+)/)?.[1];
  if (!raw) throw fail('Войдите в кабинет по коду из письма.', 401);
  const session = await db().prepare('SELECT user FROM sessions WHERE hash=? AND expires>?')
    .bind(await hash(raw), Date.now()).first<{ user: string }>();
  if (!session) throw fail('Сессия завершена. Войдите ещё раз.', 401);
  return session.user;
}

export function sameOrigin(req: Request) {
  if (req.headers.get('origin') !== new URL(req.url).origin) throw fail('Недопустимый источник запроса.', 403);
}

import { recordOperation } from '../observability.mjs';
import { db, hash, fail } from '@/lib/participant/server';
import { sessionProfile, type SessionProfile } from '@/lib/participant/session-profile';
import { deleteMedia, participantFileLimit, putMedia } from '@/lib/participant/media';
import { postcards } from './catalog';
import { deliverPostcard } from './server';

const supportedTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'audio/mpeg', 'audio/mp4', 'audio/webm',
  'audio/ogg', 'audio/wav', 'video/mp4', 'video/webm', 'video/quicktime',
]);

function saved(id: string, delivery: string) {
  return Response.json({ saved: true, id, delivery: delivery === 'sending' ? 'queued' : delivery },
    { headers: { 'Cache-Control': 'no-store' } });
}

async function existingPost(id: string, user: string | null, ip: string) {
  const existing = await db().prepare('SELECT state,delivery,ip,user FROM broadcast_posts WHERE id=?')
    .bind(id).first<{ state: string; delivery: string; ip: string; user: string | null }>();
  if (!existing) throw fail('Можно передать до пяти поздравлений в час. Попробуйте немного позже.', 429);
  if (user ? existing.user !== user : existing.user || existing.ip !== ip) {
    throw fail('Создайте новое поздравление.', 409);
  }
  if (existing.state !== 'saved') throw fail('Сообщение ещё сохраняется. Повторите через минуту.', 409);
  return saved(id, existing.delivery);
}

async function attach(id: string, user: string, file: File, type: string, now: number) {
  const mediaId = crypto.randomUUID();
  const key = `broadcast/${id}/${mediaId}`;
  const database = db();
  try {
    await putMedia(key, file, type, user);
    try {
      await database.batch([
        database.prepare('INSERT INTO media(id,user,key,name,type,kind,size,consent,created) VALUES(?,?,?,?,?,?,?,?,?)')
          .bind(mediaId, user, key, file.name.slice(0, 150), type, 'greeting', file.size, 1, now),
        database.prepare("UPDATE broadcast_posts SET state='saved',media_id=? WHERE id=?").bind(mediaId, id),
      ]);
    } catch (error) {
      await deleteMedia(key).catch(() => {});
      throw error;
    }
  } catch (error) {
    await database.prepare("DELETE FROM broadcast_posts WHERE id=? AND state='saving'").bind(id).run().catch(() => {});
    throw error;
  }
}

export async function validateBroadcast(request: Request, form: FormData) {
  const get = (key: string) => String(form.get(key) || '').trim();
  const id = get('id'), intent = get('kind'), recipient = get('recipient'), email = get('email').toLowerCase();
  const body = get('body'), template = get('template'), track = get('track');
  const file = form.get('file');
  const attachment = file instanceof File && file.size > 0 ? file : null;
  const type = attachment?.type.split(';')[0] ?? '';
  // Older clients submit an order as a text greeting addressed to the radio editor.
  const order = (intent === 'order' || intent === 'greeting') && recipient === 'Редактор радио' &&
    track.length > 0 && track.length <= 200 && body.length <= 600 &&
    !form.has('file') && !email && !template && !form.has('agglomeration');
  const kind = intent === 'order' ? 'greeting' : intent;
  if (!/^[a-f0-9-]{36}$/.test(id) || !['greeting', 'postcard'].includes(kind)) {
    throw fail('Обновите форму и попробуйте ещё раз.');
  }
  let owner: SessionProfile | null = null;
  try {
    owner = await sessionProfile(request);
  } catch (error) {
    if (!order || (error as { status?: number }).status !== 401) throw error;
  }
  const user = owner?.id ?? null;
  if (!order && (intent === 'order' || track)) throw fail('Закажите песню через «Стол заказов».');
  const name = (owner && [owner.first, owner.last].filter(Boolean).join(' ')) || get('name');
  const position = owner ? (kind === 'postcard' ? owner.agglomeration : owner.position) : get('position');
  const agglomeration = kind === 'greeting' ? get('agglomeration') : '';
  if (name.length < 2 || name.length > 120 || position.length > 120 || recipient.length < 2 ||
      recipient.length > 150 || body.length > 2000 || track.length > 200 ||
      [name, position, recipient, body, track, email, template, agglomeration].some(value => value.includes('\0'))) {
    throw fail('Проверьте имя, получателя и длину сообщения.');
  }
  if (kind === 'greeting' && form.has('agglomeration') && (agglomeration.length < 2 || agglomeration.length > 120)) {
    throw fail('Проверьте название агломерации.');
  }
  if (kind === 'greeting' && form.get('consent') !== 'true') throw fail('Разрешите передать поздравление редактору эфира.');
  if (!body && !attachment) throw fail('Добавьте текст или голосовое сообщение.');
  if (attachment && (!user || attachment.size > participantFileLimit || !supportedTypes.has(type))) {
    throw fail('Прикрепите изображение, аудио или видео до 25 МБ.');
  }
  if (kind === 'postcard' && (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ||
      email.length > 254 || !postcards.some(t => t.id === template) || !body || body.length > 600 || attachment)) {
    throw fail('Для открытки нужны адрес коллеги, шаблон и текст до 600 символов.');
  }

  const ip = await hash(request.headers.get('cf-connecting-ip') || 'unknown');
  return { id, user, kind, name, position, agglomeration, recipient, email, body, template, track, ip, attachment, type };
}

export async function submitBroadcast(request: Request, form: FormData) {
  const { id, user, kind, name, position, agglomeration, recipient, email, body, template, track, ip, attachment, type } =
    await validateBroadcast(request, form);
  const now = Date.now(), card = kind === 'postcard';
  // Save text atomically. Only uploads need an intermediate state while writing the object.
  const reserved = await db().prepare(`INSERT INTO broadcast_posts
    (id,user,kind,sender_name,position,agglomeration,recipient,recipient_email,body,template,track,ip,state,delivery,created,attempted)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0
    WHERE (SELECT COUNT(*) FROM broadcast_posts
      WHERE ((CAST(? AS TEXT) IS NOT NULL AND user=?) OR (CAST(? AS TEXT) IS NULL AND ip=?)) AND created>?)<5
    ON CONFLICT(id) DO NOTHING RETURNING id`).bind(
    id, user, kind, name, position, agglomeration, recipient, card ? email : '', body, card ? template : '', track, ip,
    attachment ? 'saving' : 'saved', card ? 'queued' : 'editor', now, user, user, user, ip, now - 3600000,
  ).first();
  if (!reserved) return existingPost(id, user, ip);
  if (attachment && user) await attach(id, user, attachment, type, now);
  recordOperation(card ? 'postcard_save' : 'broadcast_save','accepted');
  return saved(id, card ? await deliverPostcard(id) : 'editor');
}

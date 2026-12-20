import { db, fail } from '@/lib/participant/server';
import { sessionProfile } from '@/lib/participant/session-profile';

export async function saveLegacyMessage(request: Request, input: Record<string, unknown>) {
  const { id: user } = await sessionProfile(request);
  const body = String(input.body || '').trim();
  const database = db();
  const now = Date.now();
  if (input.action === 'contact') {
    const recipient = String(input.recipient || 'Техническая поддержка').slice(0, 150);
    const email = String(input.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || body.length < 5 || body.length > 2000) {
      throw fail('Укажите почту для ответа и вопрос от 5 до 2000 символов.');
    }
    const saved = await database.prepare(`INSERT INTO messages(id,user,kind,recipient,body,created)
      SELECT ?,?,'support',?,?,?
      WHERE (SELECT COUNT(*) FROM messages WHERE user=? AND kind='support' AND created>?)<5 RETURNING id`)
      .bind(crypto.randomUUID(), user, recipient + ' / ' + email, body, now, user, now - 3600000).first();
    if (!saved) throw fail('Слишком много обращений. Попробуйте позже.', 429);
  } else if (input.action === 'message') {
    const recipient = String(input.recipient || '').trim();
    const kind = String(input.kind || 'greeting');
    const media = input.mediaId ? String(input.mediaId) : null;
    if (!['greeting', 'support', 'organizers'].includes(kind) || body.length > 2000 ||
        recipient.length > 150 || (!body && !media)) throw fail('Добавьте текст или запись.');
    const saved = await database.prepare(`INSERT INTO messages(id,user,kind,recipient,body,media_id,created)
      SELECT ?,?,?,?,?,?,?
      WHERE (CAST(? AS TEXT) IS NULL OR EXISTS (SELECT 1 FROM media WHERE id=? AND user=?))
      AND (SELECT COUNT(*) FROM messages WHERE user=? AND created>?)<10 RETURNING id`)
      .bind(crypto.randomUUID(), user, kind, recipient, body, media, now, media, media, user, user, now - 3600000).first();
    if (!saved) {
      if (media && !await database.prepare('SELECT id FROM media WHERE id=? AND user=?').bind(media, user).first()) {
        throw fail('Вложение недоступно.');
      }
      throw fail('Можно отправить до 10 сообщений в час.', 429);
    }
  } else {
    throw fail('Неизвестное действие.');
  }
  return Response.json({ saved: true }, { headers: { 'Cache-Control': 'no-store' } });
}

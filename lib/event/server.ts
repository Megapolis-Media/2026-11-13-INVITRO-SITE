import { db, settings, fail, hasStudioAccess } from '@/lib/participant/server';
import { defaultConfig, type EventConfig, phases, blockNames, mediaURL, updateSavedConfig, type Scene } from './config';

export function authorize(req: Request) {
  if (!hasStudioAccess(req)) throw fail('Проверьте пароль.', 401);
}

export async function state() {
  const row = await db().prepare('SELECT * FROM event_control WHERE id=1')
    .first<{ draft: string; published: string; revision: number; updated: number }>();
  return row ? {
    draft: updateSavedConfig(JSON.parse(row.draft)),
    published: updateSavedConfig(JSON.parse(row.published)),
    revision: row.revision, updated: row.updated,
  } : { draft: structuredClone(defaultConfig), published: structuredClone(defaultConfig), revision: 0, updated: 0 };
}

export function validate(c: EventConfig): EventConfig {
  if (!c || !phases.includes(c.mode) || typeof c.scheduleEnabled !== 'boolean') throw fail('Выберите режим сайта.');
  if (typeof c.liveAt !== 'string' || typeof c.afterAt !== 'string' ||
      !Number.isFinite(Date.parse(c.liveAt)) || !Number.isFinite(Date.parse(c.afterAt)) ||
      Date.parse(c.afterAt) <= Date.parse(c.liveAt)) throw fail('Время повтора должно быть позже начала эфира.');
  for (const key of ['opener', 'liveUrl', 'replayUrl', 'radioUrl'] as const) {
    if (typeof c[key] !== 'string' || c[key].length > 2000 || !mediaURL(c[key])) {
      throw fail('Для видео и радио используйте HTTPS-ссылки.');
    }
  }

  // Persist only fields defined by the site contract. The published object is returned to visitors.
  const scenes = {} as EventConfig['scenes'];
  for (const phase of phases) {
    const source = c.scenes?.[phase];
    if (!source) throw fail('Не хватает настроек режима.');
    const blocks = {} as Scene['blocks'];
    for (const key of Object.keys(blockNames) as (keyof Scene['blocks'])[]) {
      if (typeof source.blocks?.[key] !== 'boolean') throw fail('Проверьте переключатели блоков.');
      blocks[key] = source.blocks[key];
    }
    const scene = { blocks } as Scene;
    for (const key of ['title', 'intro', 'mediaTitle', 'mediaText', 'radioTitle', 'radioText',
      'gamesTitle', 'ordersTitle', 'ordersText', 'ticketTitle', 'ticketText'] as const) {
      if (typeof source[key] !== 'string' || source[key].length > 500) throw fail('Текст блока: не более 500 символов.');
      scene[key] = source[key];
    }
    scenes[phase] = scene;
  }
  if (!Array.isArray(c.winners) || c.winners.length > 100) throw fail('Не более 100 победителей.');
  for (const w of c.winners) {
    if (!w || !Number.isSafeInteger(w.ticket) || w.ticket < 1 || !Number.isInteger(w.place) ||
        w.place < 1 || w.place > 100 || typeof w.prize !== 'string' || w.prize.length > 200 ||
        typeof w.avatar !== 'string' || w.avatar.length > 2000 || !mediaURL(w.avatar)) throw fail('Проверьте данные победителя.');
  }
  const { mode, scheduleEnabled, liveAt, afterAt, opener, liveUrl, replayUrl, radioUrl, winners } = c;
  return { mode, scheduleEnabled, liveAt, afterAt, opener, liveUrl, replayUrl, radioUrl, scenes, winners };
}

export async function signature(value: string) {
  const token = settings().STUDIO_ACCESS_TOKEN;
  if (!token) throw fail('Подпись экрана не настроена.', 503);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(token),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))))
    .map(n => n.toString(16).padStart(2, '0')).join('');
}

export async function overlayAuthorized(req: Request) {
  const params = new URL(req.url).searchParams;
  const expires = Number(params.get('expires')), sig = params.get('sig') || '';
  if (!settings().STUDIO_ACCESS_TOKEN || !Number.isSafeInteger(expires) ||
      expires < Date.now() || expires > Date.now() + 86400000 || sig !== await signature(`overlay:${expires}`)) {
    throw fail('Ссылка экрана истекла. Создайте новую в пульте.', 401);
  }
}

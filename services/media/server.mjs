import { validType } from './types.mjs';
import { config, serve } from '../shared/http.mjs';
import { env } from './environment.mjs';
import { validateBroadcast } from '../../lib/broadcast/submit.ts';
import { fail, hasStudioAccess, responseError } from '../../lib/participant/server.ts';
import { sessionProfile } from '../../lib/participant/session-profile.ts';
import { editorFileLimit, participantFileLimit, readUploadForm } from '../../lib/participant/media.ts';
import { download, remove, save } from './storage.mjs';

const identity = URL.parse(config('INVITRO_IDENTITY_SERVICE_URL') ?? '');
const token = config('INVITRO_IDENTITY_SERVICE_TOKEN');
if (!identity || !['http:', 'https:'].includes(identity.protocol) || identity.username || identity.password ||
    !/^[a-f0-9]{64}$/.test(token ?? '') || token === config('INVITRO_MEDIA_TOKEN')) {
  throw new Error('Invalid identity service configuration');
}
env.INVITRO_IDENTITY_SERVICE_URL = identity.origin;
env.INVITRO_IDENTITY_SERVICE_TOKEN = token;
for (const name of ['STUDIO_ACCESS_TOKEN', 'STUDIO_LOGIN', 'STUDIO_PASSWORD']) env[name] = config(name);

async function upload(request, pool, mode) {
  const editor = mode === 'editor';
  const limit = editor ? editorFileLimit : participantFileLimit;
  const owner = mode === 'participant' ? await sessionProfile(request) : null;
  const form = await readUploadForm(request, limit, editor ? 'Максимальный размер файла — 30 МиБ.' : 'Максимальный размер файла — 25 МиБ.');
  const file = form.get('file');
  if (!(file instanceof File) || !file.size || file.size > limit || form.getAll('file').length !== 1) {
    throw fail('Выберите один файл допустимого размера.');
  }
  const type = file.type.split(';')[0];
  const bytes = Buffer.from(await file.slice(0, 12).arrayBuffer());
  if (!validType(bytes, type, editor)) throw fail('Проверьте формат и содержимое файла.');
  if (editor) return save(pool, { file, type });
  if (mode === 'greeting') {
    const greeting = await validateBroadcast(request, form);
    if (!greeting.user || greeting.kind !== 'greeting') throw fail('Проверьте форму приветствия.');
    return save(pool, { file, type, user: greeting.user, kind: 'greeting', greeting });
  }
  const kind = String(form.get('kind') || 'attachment');
  if (!['photo','intro','greeting','attachment'].includes(kind) || form.get('consent') !== 'true') {
    throw fail('Подтвердите разрешение использовать материал в корпоративном эфире.');
  }
  if (kind === 'photo' && !type.startsWith('image/')) throw fail('Для фотографии выберите изображение.');
  return save(pool, { file, type, kind, user: owner.id });
}

function handler(mode) {
  return async (request, pool) => {
    try {
      if (['studio', 'editor'].includes(mode) && !hasStudioAccess(request)) throw fail('Требуется доступ команды эфира.', 403);
      if (mode === 'remove') {
        const { id } = await request.json();
        if (typeof id !== 'string' || !id || id.length > 128) throw fail('Укажите файл.');
        return await remove(pool, id, (await sessionProfile(request)).id);
      }
      if (request.method === 'POST') return await upload(request, pool, mode);
      const id = new URL(request.url).searchParams.get('media');
      if (!id || id.length > 128 || (mode === 'event' && !/^[0-9a-f-]{36}$/.test(id))) throw fail('Файл не найден.', 404);
      const user = mode === 'participant' ? (await sessionProfile(request)).id : null;
      return await download(pool, request, id, mode, user);
    } catch (error) {
      return responseError(error);
    }
  };
}

serve({
  service: 'media', env, dbUrl: config('INVITRO_MEDIA_DB_URL'), token: config('INVITRO_MEDIA_TOKEN'),
  bind: process.env.INVITRO_MEDIA_BIND, port: 8096,
  async ready(pool) {
    await pool.query('SELECT data FROM invitro_media.chunks LIMIT 0');
    const missing = await pool.query(`SELECT 1 FROM media m LEFT JOIN invitro_media.objects o ON o.key=m.key
      WHERE o.size IS DISTINCT FROM m.size
      UNION ALL SELECT 1 FROM media_upload_usage u LEFT JOIN invitro_media.objects o ON o.key=u.object_key
      WHERE (u.object_key='' AND u.bytes>0) OR (u.object_key<>'' AND o.size IS DISTINCT FROM u.bytes) LIMIT 1`);
    if (missing.rowCount) throw new Error('Pending media migration');
  },
  uploads: new Set(['/participant', '/greeting', '/editor']),
  routes: new Map([
    ['/participant', { GET: handler('participant'), POST: handler('participant') }],
    ['/remove', { POST: handler('remove') }],
    ['/greeting', { POST: handler('greeting') }],
    ['/editor', { POST: handler('editor') }],
    ['/studio', { GET: handler('studio') }],
    ['/event', { GET: handler('event') }],
  ]),
  accepts: () => true,
});

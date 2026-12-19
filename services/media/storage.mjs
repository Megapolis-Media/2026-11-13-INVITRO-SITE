import { fail } from '../../lib/participant/server.ts';
import { accountMediaLimit, participantMediaLimit, mediaLimit } from '../../lib/participant/media.ts';
import { chunkSize, transaction, writeObject } from './blobs.mjs';

// Only media writes take this lock. The shared gateway lock is needed for publishing a greeting only.
const lock = 'SELECT pg_advisory_xact_lock(62722062)';
const duplicate = Symbol('already saved');
function checkStatus(status, expected) {
  if (status === 'existing') throw duplicate;
  if (status === 'limited') throw fail('Можно передать до пяти поздравлений в час. Попробуйте немного позже.', 429);
  if (status !== expected) throw fail('Создайте новое поздравление.', 409);
}

export async function save(pool, { file, type, user = null, kind, greeting }) {
  const id = crypto.randomUUID();
  const key = greeting ? 'broadcast/' + greeting.id + '/' + id : user ? 'participants/' + user + '/' + id : 'event/' + id;
  try {
    await transaction(pool, async db => {
      await db.query(lock);
      const now = Date.now();
      if (greeting) {
        const { rows: [check] } = await db.query('SELECT invitro_media.greeting_status($1,$2,$3) AS status',
          [greeting.id, user, now]);
        checkStatus(check.status, 'available');
      }
      if (user) {
        const { rows: [count] } = await db.query('SELECT count(*) AS n FROM media WHERE "user"=$1', [user]);
        if (count.n >= 20) throw fail('Достигнут лимит в 20 файлов. Удалите ненужные материалы.');
      }
      const result = await db.query(`INSERT INTO media_upload_usage(object_key,bytes,owner)
        SELECT $1::text,$2::bigint,$3::text FROM media_upload_usage
        HAVING coalesce(sum(bytes),0)+$2 <= $4 AND ($3 IS NULL OR (
          coalesce(sum(bytes) FILTER (WHERE owner IS NOT NULL),0)+$2 <= $5 AND
          coalesce(sum(bytes) FILTER (WHERE owner=$3),0)+$2 <= $6))`,
      [key, file.size, user, mediaLimit, participantMediaLimit, accountMediaLimit]);
      if (!result.rowCount) throw fail('Достигнут лимит хранения медиа. Освободите место или отправьте текст без файла.', 507);
      await writeObject(db, key, file, type);
      if (user) {
        await db.query('INSERT INTO media(id,"user",key,name,type,kind,size,consent,created) VALUES($1,$2,$3,$4,$5,$6,$7,1,$8)',
          [id, user, key, file.name.slice(0, 150), type, kind, file.size, now]);
        if (greeting) {
          // Recheck after the chunks are ready, in case a text post used the last slot.
          await db.query('SELECT pg_advisory_xact_lock(62722061)');
          const { rows: [{ status }] } = await db.query(
            'SELECT invitro_media.greeting($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS status',
            [greeting.id, user, id, greeting.name, greeting.position, greeting.agglomeration,
              greeting.recipient, greeting.body, greeting.ip, now]);
          checkStatus(status, 'posted');
        }
      }
    });
  } catch (error) {
    if (error !== duplicate) throw error;
  }
  if (greeting) return Response.json({ saved: true, id: greeting.id, delivery: 'editor' });
  return Response.json(user ? { id, name: file.name, size: file.size, type, kind } : { url: '/api/event/media/' + id });
}

export async function remove(pool, id, user) {
  return transaction(pool, async db => {
    await db.query(lock);
    const { rows: [row] } = await db.query('DELETE FROM media WHERE id=$1 AND "user"=$2 RETURNING key', [id, user]);
    if (row) {
      await db.query('DELETE FROM invitro_media.objects WHERE key=$1', [row.key]);
      await db.query('DELETE FROM media_upload_usage WHERE object_key=$1', [row.key]);
    }
    return new Response(null, { status: 204 });
  });
}

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

export async function download(pool, request, id, access, user) {
  const event = access === 'event';
  const query = event ? 'SELECT key,size,mime FROM invitro_media.objects WHERE key=$1'
    : 'SELECT o.key,o.size,o.mime FROM invitro_media.objects o JOIN media m ON m.key=o.key WHERE m.id=$1 AND ' +
      (access === 'studio' ? 'm.consent=1' : 'm."user"=$2');
  const { rows: [row] } = await pool.query(query, event ? ['event/' + id] : user ? [id, user] : [id]);
  if (!row) throw fail('Файл не найден.', 404);
  const { key, size, mime } = row;
  const header = request.headers.get('range');
  const range = header === null ? { start: 0, end: size - 1 } : byteRange(header, size);
  if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  const { start, end } = range;
  const headers = new Headers({
    'Cache-Control': event ? 'public, max-age=86400' : 'private, no-store',
    'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Content-Type': mime,
    'Content-Length': String(end - start + 1),
  });
  if (header) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  let part = Math.floor(start / chunkSize);
  const body = new ReadableStream({
    async pull(controller) {
      const { rows: [chunk] } = await pool.query('SELECT data FROM invitro_media.chunks WHERE key=$1 AND part=$2', [key, part]);
      const offset = part * chunkSize;
      if (!chunk || chunk.data.length !== Math.min(size - offset, chunkSize)) throw new Error('Missing media chunk');
      controller.enqueue(chunk.data.subarray(Math.max(0, start - offset), end - offset + 1));
      if (++part * chunkSize > end) controller.close();
    },
  });
  return new Response(body, { status: header ? 206 : 200, headers });
}

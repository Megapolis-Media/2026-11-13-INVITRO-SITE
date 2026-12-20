import { db, fail, settings } from './context';

const MiB = 1024 ** 2;
const GiB = 1024 ** 3;
export const participantFileLimit = 25 * MiB;
export const editorFileLimit = 30 * MiB;
const uploadFormOverhead = MiB;
export const mediaLimit = 5 * GiB;
export const participantMediaLimit = 3 * GiB;
export const accountMediaLimit = 100 * MiB;

export async function readUploadForm(request: Request, fileLimit: number, errorMessage: string) {
  const maxBytes = fileLimit + uploadFormOverhead;
  if (Number(request.headers.get('content-length')) > maxBytes) throw fail(errorMessage, 413);
  let bytes = 0;
  let oversized = false;
  const body = request.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes) {
        oversized = true;
        controller.error(new RangeError('Multipart request limit'));
      } else {
        controller.enqueue(chunk);
      }
    },
  }));
  try {
    return await new Response(body, {
      headers: { 'content-type': request.headers.get('content-type') ?? '' },
    }).formData();
  } catch (error) {
    if (oversized) throw fail(errorMessage, 413);
    throw error;
  }
}

async function accountExistingMedia() {
  const database = db();
  // The empty key is reserved for legacy objects without a database record.
  if (await database.prepare("SELECT 1 FROM media_upload_usage WHERE object_key = ''").first()) return;
  let bytes = 0;
  let cursor: string | undefined;
  const bucket = settings().MEDIA;
  do {
    const page = await bucket.list({ cursor });
    for (const object of page.objects) bytes += object.size;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  // A concurrent initializer can only win before any new object is accepted.
  await database.prepare(`INSERT OR IGNORE INTO media_upload_usage (object_key, bytes, owner)
    SELECT '', MAX(0, ? - COALESCE(SUM(bytes), 0)), NULL FROM media_upload_usage`).bind(bytes).run();
}

export async function putMedia(key: string, file: File, contentType: string, owner: string | null = null) {
  await accountExistingMedia();
  const reserved = await db().prepare(`INSERT INTO media_upload_usage (object_key, bytes, owner)
    SELECT ?1, ?2, ?3
    WHERE (SELECT COALESCE(SUM(bytes), 0) FROM media_upload_usage) + ?2 <= ?4
      AND (?3 IS NULL OR (
        (SELECT COALESCE(SUM(bytes), 0) FROM media_upload_usage WHERE owner IS NOT NULL) + ?2 <= ?5
        AND (SELECT COALESCE(SUM(bytes), 0) FROM media_upload_usage WHERE owner = ?3) + ?2 <= ?6
      ))
    RETURNING object_key`).bind(key, file.size, owner, mediaLimit, participantMediaLimit, accountMediaLimit).first();
  if (!reserved) throw fail('Достигнут лимит хранения медиа. Освободите место или отправьте текст без файла.', 507);

  try {
    await settings().MEDIA.put(key, file.stream(), { httpMetadata: { contentType } });
  } catch (error) {
    // Keep the reservation if deletion cannot confirm the object was removed.
    await deleteMedia(key).catch(() => {});
    throw error;
  }
}

export async function deleteMedia(key: string) {
  await settings().MEDIA.delete(key);
  await db().prepare('DELETE FROM media_upload_usage WHERE object_key = ?').bind(key).run();
}

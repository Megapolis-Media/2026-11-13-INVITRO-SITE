import { timingSafeEqual } from 'node:crypto';

const alphabet = /^(?:post|message):[A-Za-z0-9_-]{1,128}$/;
const decimal = /^(0|[1-9][0-9]{0,15})$/;
const fields = new Set(['section','after_ms','after_id','limit']);

export async function allowed(header: string | null, digest: string | undefined) {
  // A distinct 32-byte random key; the server stores only its SHA-256 digest.
  const key = header?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!key || !digest || !/^[a-f0-9]{64}$/.test(digest)) return false;
  const actual = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return timingSafeEqual(new Uint8Array(actual), Buffer.from(digest, 'hex'));
}

export function selection(params: URLSearchParams, now: number) {
  for (const [k] of params) if (!fields.has(k) || params.getAll(k).length !== 1) return null;
  const section = params.get('section');
  if (section !== 'greetings' && section !== 'orders') return null;
  const rawTime = params.get('after_ms');
  const rawLimit = params.get('limit') ?? '50';
  const afterId = params.get('after_id') ?? '';
  if ((rawTime !== null && !decimal.test(rawTime)) || !decimal.test(rawLimit) ||
      (params.has('after_id') && (rawTime === null || !alphabet.test(afterId)))) return null;
  const afterMs = rawTime === null ? now - 86_400_000 : Number(rawTime);
  const limit = Number(rawLimit);
  if (!Number.isSafeInteger(afterMs) || afterMs > now || limit < 1 || limit > 100) return null;
  return { section, afterMs, afterId, limit } as const;
}

export const sql = {
  greetings: `SELECT * FROM (
    SELECT id, created, 'post:' || id AS cursor_id, sender_name AS sender, recipient, body
    FROM broadcast_posts WHERE state='saved' AND kind='greeting' AND trim(track)=''
      AND media_id IS NULL AND trim(body)<>''
    UNION ALL
    SELECT m.id, m.created, 'message:' || m.id AS cursor_id,
      trim(coalesce(p.first,'') || ' ' || coalesce(p.last,'')) AS sender, m.recipient, m.body
    FROM messages m LEFT JOIN participants p ON p.id=m.user
    WHERE m.kind='greeting' AND m.media_id IS NULL AND trim(m.body)<>''
  ) WHERE (created,cursor_id)>(?,?) ORDER BY created,cursor_id LIMIT ?`,
  orders: `SELECT id, created, 'post:' || id AS cursor_id, sender_name AS sender, track,
    nullif(body,'Заказ песни') AS dedication
    FROM broadcast_posts WHERE state='saved' AND trim(track)<>''
    AND kind IN ('order','greeting') AND media_id IS NULL
    AND (created,'post:' || id)>(?,?) ORDER BY created, cursor_id LIMIT ?`,
} as const;

export const cacheHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Vary': 'Authorization',
};

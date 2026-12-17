import { db, settings } from '@/lib/participant/server';
import { allowed, cacheHeaders, selection, sql } from '@/lib/autodj/inbox';

export const dynamic = 'force-dynamic';
type Row = { id: string; created: number; cursor_id: string; sender: string | null };

export async function GET(req: Request) {
  const { AUTODJ_READ_TOKEN_SHA256, AUTODJ_RATE_LIMIT } = settings() as ReturnType<typeof settings> & {
    AUTODJ_READ_TOKEN_SHA256?: string;
    AUTODJ_RATE_LIMIT: RateLimit;
  };
  if (!await allowed(req.headers.get('authorization'), AUTODJ_READ_TOKEN_SHA256)) {
    return Response.json({ error: 'unauthorized' }, {
      status: 401, headers: { ...cacheHeaders, 'WWW-Authenticate': 'Bearer' },
    });
  }
  try {
    // Both sections use the budget of the single service credential.
    const { success } = await AUTODJ_RATE_LIMIT.limit({ key: 'inbox' });
    if (!success) {
      return Response.json({ error: 'rate_limited' }, {
        status: 429, headers: { ...cacheHeaders, 'Retry-After': '60' },
      });
    }
    const opts = selection(new URL(req.url).searchParams, Date.now());
    if (!opts) return Response.json({ error: 'invalid_query' }, { status: 400, headers: cacheHeaders });
    const { results } = await db().prepare(sql[opts.section])
      .bind(opts.afterMs, opts.afterId, opts.limit + 1).all<Row>();
    const page = results.slice(0, opts.limit);
    const last = page.at(-1);
    const next = last ? { after_ms: last.created, after_id: last.cursor_id } : null;
    const rows = page.map(({ cursor_id, ...row }) => ({ ...row, source_id: cursor_id }));
    return Response.json({
      section: opts.section, rows, next, has_more: results.length > opts.limit,
    }, { headers: cacheHeaders });
  } catch {
    return Response.json({ error: 'temporarily_unavailable' }, { status: 503, headers: cacheHeaders });
  }
}

import { db } from '@/lib/participant/server';
import { cacheHeaders, selection, sql } from './inbox';

type Row = { id: string; created: number; cursor_id: string; sender: string | null };

export async function readAutoDJ(req: Request) {
  try {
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

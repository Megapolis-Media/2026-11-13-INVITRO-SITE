import { db, fail } from './server';

export type DrawQuery = { ids: number[] } | { digit: number };
export type DrawTicket = { id: number; kind: string; name: string; agglomeration: string };

export function validDrawQuery(value: unknown): value is DrawQuery {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1) return false;
  if ('ids' in value) {
    return Array.isArray(value.ids) && value.ids.length > 0 && value.ids.length <= 100 &&
      value.ids.every(id => Number.isSafeInteger(id) && id > 0);
  }
  return 'digit' in value && typeof value.digit === 'number' && Number.isInteger(value.digit) &&
    value.digit >= 1 && value.digit <= 9;
}

// The editor needs the public ticket fields, never participant IDs, addresses or session data.
export async function readDraw(query: DrawQuery): Promise<DrawTicket[]> {
  if (!validDrawQuery(query)) throw fail('Проверьте номера билетов.');
  const exact = 'ids' in query;
  const filter = exact ? `t.id IN (${query.ids.map(() => '?').join(',')})` : '(t.id-1)%10=?';
  const { results } = await db().prepare(`SELECT t.id,t.kind,p.first,p.last,p.agglomeration
    FROM tickets t JOIN participants p ON p.id=t.user
    WHERE ${filter} ORDER BY t.id`).bind(...(exact ? query.ids : [query.digit]))
    .all<{ id: number; kind: string; first: string; last: string; agglomeration: string }>();
  return results.map(({ id, kind, first, last, agglomeration }) =>
    ({ id, kind, name: [first, last].join(' '), agglomeration }));
}

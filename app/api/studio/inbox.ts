import {db,fail} from '@/lib/participant/server';
import {filters,pageSize,sections,type Section,type InboxRow} from '@/lib/broadcast/inbox';

// Radio orders were saved as greetings with a track, including before the dedicated order form.
const posts = `SELECT b.id,b.created,sender_name AS sender,
  trim(position || CASE WHEN position<>'' AND agglomeration<>'' THEN ' · ' ELSE '' END || agglomeration) AS details,
  recipient,body,f.id AS media,b.kind FROM broadcast_posts b LEFT JOIN media f ON f.id=b.media_id AND f.consent=1 WHERE state='saved'`;
const messages = `SELECT m.id,m.created,trim(coalesce(p.first,'') || ' ' || coalesce(p.last,'')) AS sender,
  p.agglomeration AS details,m.recipient,m.body,f.id AS media,m.kind
  FROM messages m LEFT JOIN participants p ON p.id=m.user LEFT JOIN media f ON f.id=m.media_id AND f.consent=1`;
const sources = {
  greetings: `${posts} AND b.kind='greeting' AND trim(track)=''
    UNION ALL ${messages} WHERE m.kind='greeting'`,
  orders: `SELECT id,created,sender_name AS sender,track,nullif(body,'Заказ песни') AS body
    FROM broadcast_posts WHERE state='saved' AND (kind='order' OR (kind='greeting' AND trim(track)<>''))`,
  // Private postcard content and artwork are not available to the broadcast team.
  postcards: `SELECT id,created,sender_name AS sender,recipient,recipient_email AS email,delivery
    FROM broadcast_posts WHERE state='saved' AND kind='postcard'`,
  messages: `${messages} WHERE m.kind<>'greeting'`,
  files: `SELECT f.id,f.created,trim(coalesce(p.first,'') || ' ' || coalesce(p.last,'')) AS sender,
    p.position AS details,f.name AS body,f.id AS media,f.type AS kind
    FROM media f LEFT JOIN participants p ON p.id=f.user WHERE f.consent=1`,
};
const conditions: Record<string,string> = {
  all: 'TRUE', media: 'media IS NOT NULL', text: 'media IS NULL', dedication: "coalesce(body,'')<>''",
  queued: "delivery='queued'", sending: "delivery='sending'", sent: "delivery='sent'", undelivered: "delivery='undelivered'",
  support: "kind='support'", organizers: "kind='organizers'",
  image: "kind LIKE 'image/%'", audio: "kind LIKE 'audio/%'", video: "kind LIKE 'video/%'",
};

export async function inbox(params: URLSearchParams) {
  const section = params.get('section') as Section;
  const filter = params.get('filter') ?? 'all';
  const page = Number(params.get('page') ?? 0);
  const order = params.get('sort') === 'oldest' ? 'ASC' : 'DESC';
  if (!Object.hasOwn(sections,section) || !Object.hasOwn(filters[section],filter)
      || !Number.isSafeInteger(page * pageSize) || !Number.isInteger(page) || page < 0) {
    throw fail('Проверьте раздел и фильтр заявок.');
  }
  // Only predefined SQL fragments are used. Count the whole queue, not just the current page.
  const source = `FROM (${sources[section]}) WHERE ${conditions[filter]}`;
  const totals = Object.entries(sources).map(([key,sql])=>`(SELECT count(*) FROM (${sql})) AS ${key}`);
  if (filter !== 'all') totals.push(`(SELECT count(*) ${source}) AS filtered`);
  const [counts, result] = await Promise.all([
    db().prepare('SELECT '+totals.join(', ')).first<Record<string,number>>(),
    db().prepare(`SELECT * ${source} ORDER BY created ${order},id ${order} LIMIT ? OFFSET ?`)
      .bind(pageSize,page*pageSize).all<InboxRow>(),
  ]);
  if (!counts) throw fail('Не удалось подсчитать заявки.',500);
  const {filtered,...categories} = counts;
  return {counts:categories,total:filtered ?? counts[section],rows:result.results};
}

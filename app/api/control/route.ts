import type { EventConfig } from '@/lib/event/config';
import { exactTicketId } from '@/lib/event/drawn-ticket';
import { authorize, state, validate, signature } from '@/lib/event/server';
import { verifiedWinners, lookup, matchingTickets, roundTickets } from '@/lib/event/draw';
import { forwardEvent } from '@/lib/event/forward';
import { db, sameOrigin, responseError, fail, ticketNumber } from '@/lib/participant/server';

export const dynamic = 'force-dynamic';
const json = (body: unknown) => Response.json(body, { headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: Request) {
  try {
    authorize(req);
    const forwarded = await forwardEvent(req, '/api/control');
    if (forwarded) return forwarded;
    const params = new URL(req.url).searchParams;
    const round = params.get('round'), drawn = params.get('drawn'), ticket = params.get('ticket');
    if (round !== null) {
      const id = exactTicketId(round);
      if (id === null || !/^[1-9]{3}$/.test(String((id - 1) % 1000))) {
        throw fail('Введите группу и три цифры от 1 до 9, например 12-746.');
      }
      const matches = (await roundTickets(id)).map(({ id, name, agglomeration }) =>
        ({ number: ticketNumber(id), name, agglomeration }));
      return json({ matches });
    }
    if (drawn !== null) {
      const matches = await matchingTickets(drawn);
      return json({ matches: matches.map(t => ({ ...t, number: ticketNumber(t.id) })) });
    }
    if (ticket !== null) {
      const id = exactTicketId(ticket);
      if (id === null) throw fail('Формат билета: 1-111');
      return json({ ...await lookup(id), number: ticketNumber(id) });
    }
    const current = await state();
    const audit = await db().prepare('SELECT action,created,revision FROM event_audit ORDER BY created DESC LIMIT 20').all();
    return json({ ...current, audit: audit.results });
  } catch (error) { return responseError(error); }
}

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    authorize(req);
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Проверьте данные пульта.');
    const forwarded = await forwardEvent(req, '/api/control', input);
    if (forwarded) return forwarded;
    const { action, visible, ticket, revision, config } = input as {
      action?: string; visible?: boolean; ticket?: number; revision?: number; config: EventConfig;
    };
    if (action === 'overlayLink') {
      const expires = Date.now() + 12 * 3600000;
      const sig = await signature(`overlay:${expires}`);
      return json({ url: `${new URL(req.url).origin}/overlay?expires=${expires}&sig=${sig}` });
    }
    if (action === 'overlay') {
      if (typeof visible !== 'boolean') throw fail('Выберите показать или скрыть.');
      if (visible) {
      if (typeof ticket !== 'number') throw fail('Проверьте номер билета.');
      await lookup(ticket);
    }
      await db().prepare('INSERT INTO overlay_state(id,ticket,visible,revision,updated) VALUES(1,?,?,1,?) ON CONFLICT(id) DO UPDATE SET ticket=excluded.ticket,visible=excluded.visible,revision=overlay_state.revision+1,updated=excluded.updated')
        .bind(visible ? ticket : null, visible ? 1 : 0, Date.now()).run();
      return json({ ok: true });
    }
    if (action !== 'save' && action !== 'publish') throw fail('Неизвестное действие.');
    const current = await state();
    if (revision !== current.revision) {
      throw fail('Другой редактор сохранил изменения. Обновите пульт перед сохранением.', 409);
    }
    const draft = await verifiedWinners(validate(config));
    const published = action === 'publish' ? draft : current.published;
    const now = Date.now(), database = db();
    // Both statements check the same revision under the database writer lock. The journal
    // entry rolls back on cancellation, validation failure or an interrupted write.
    const [, result] = await database.batch([
      database.prepare(`INSERT INTO event_audit(id,action,created,revision)
        SELECT ?,?,?,? WHERE COALESCE((SELECT revision FROM event_control WHERE id=1),0)=?`)
        .bind(crypto.randomUUID(), action === 'publish' ? 'Опубликованы настройки сайта' : 'Сохранён черновик',
          now, revision + 1, revision),
      database.prepare('INSERT INTO event_control(id,draft,published,revision,updated) VALUES(1,?,?,1,?) ON CONFLICT(id) DO UPDATE SET draft=excluded.draft,published=excluded.published,revision=event_control.revision+1,updated=excluded.updated WHERE event_control.revision=?')
        .bind(JSON.stringify(draft), JSON.stringify(published), now, revision),
    ]);
    if (!result.meta.changes) throw fail('Конфликт редактирования. Обновите пульт.', 409);
    return json({ draft, published, revision: revision + 1, updated: now });
  } catch (error) {
    if (error instanceof Error && error.message.includes('ticket_cancelled')) {
      return responseError(fail('Регистрация по билету уже сброшена. Обновите пульт.', 409));
    }
    return responseError(error);
  }
}

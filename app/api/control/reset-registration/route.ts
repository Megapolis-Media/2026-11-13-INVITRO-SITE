import {authorize} from '@/lib/event/server';
import {db, fail, responseError, sameOrigin, ticketNumber} from '@/lib/participant/server';
import {forwardParticipation} from '@/lib/participant/forward';

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    authorize(req);
    const {ticket, participant} = (await req.json() ?? {}) as {ticket?:unknown; participant?:unknown};
    if (typeof ticket !== 'number' || !Number.isSafeInteger(ticket) || ticket < 1 || typeof participant !== 'string' || !participant) {
      throw fail('Выберите билет участника в реестре.');
    }
    const forwarded = await forwardParticipation(req, {ticket, participant});
    if (forwarded) return forwarded;

    const d = db(), now = Date.now();
    // In this batch, only a successful cancellation temporarily puts a ticket in both tables.
    // A repeated or stale request must never clear a later registration.
    const target = `SELECT t.user FROM tickets t JOIN cancelled_tickets c ON c.id=t.id
                    WHERE t.id=? AND t.user=?`;
    const ownedTickets = `SELECT id FROM tickets WHERE user IN (${target})`;
    const result = await d.batch([
      d.prepare(`WITH owned AS (SELECT id FROM tickets WHERE user=?)
        INSERT INTO cancelled_tickets (id, created)
        SELECT id, ? FROM owned
        WHERE EXISTS (SELECT 1 FROM owned WHERE id=?)
          AND NOT EXISTS (SELECT 1 FROM overlay_state WHERE visible=1 AND ticket IN owned)
          AND NOT EXISTS (SELECT 1 FROM event_control, json_each(draft,'$.winners') w
                          WHERE json_extract(w.value,'$.ticket') IN owned)
          AND NOT EXISTS (SELECT 1 FROM event_control, json_each(published,'$.winners') w
                          WHERE json_extract(w.value,'$.ticket') IN owned)
          AND NOT EXISTS (SELECT 1 FROM ticket_mail WHERE ticket IN owned AND state='sending'
                          AND attempted>?)`).bind(participant, now, ticket, now-120000),
      d.prepare(`INSERT INTO event_audit(id,action,created,revision)
        SELECT ?,?,?,COALESCE((SELECT revision FROM event_control WHERE id=1),0)
        WHERE EXISTS (${target})`).bind(crypto.randomUUID(), 'Сброшена регистрация по билету '+ticketNumber(ticket), now, ticket, participant),
      d.prepare(`DELETE FROM ticket_mail WHERE ticket IN (${ownedTickets})`).bind(ticket, participant),
      d.prepare(`DELETE FROM codes WHERE email IN (SELECT email FROM participants WHERE id IN (${target}))`).bind(ticket, participant),
      ...['sessions','game_completions','game_rounds','achievements','challenges'].map(table =>
        d.prepare(`DELETE FROM ${table} WHERE user IN (${target})`).bind(ticket, participant)
      ),
      d.prepare(`UPDATE participants SET first='',last='',position='',agglomeration='',seconds=0,heartbeat=0
                 WHERE id IN (${target})`).bind(ticket, participant),
      d.prepare(`DELETE FROM tickets WHERE user IN (${target})`).bind(ticket, participant)
    ]);
    const removedTickets = result[0].meta.changes;
    if (!removedTickets) {
      throw fail('Сброс не выполнен. Обновите реестр и проверьте, что билеты участника не выбраны для пьедестала или показа в эфире и что отправка письма закончилась.', 409);
    }
    return Response.json({ok:true, removedTickets}, {headers:{'Cache-Control':'no-store'}});
  } catch (e) {
    return responseError(e);
  }
}

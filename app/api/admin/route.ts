import { db, settings, fail, sameOrigin, lotteryConfig, ticketCounts, responseError } from '@/lib/participant/server';
import { registrationMailConfigured } from '@/lib/mail/transport';
import { authorize } from '@/lib/event/server';
import { deliverTicket } from '@/lib/participant/ticket-mail';
import { forwardParticipation } from '@/lib/participant/forward';

export const dynamic = 'force-dynamic';
async function report() {
  const config = await lotteryConfig();
  const [counts, mail] = await Promise.all([
    ticketCounts(config.groups),
    db().prepare('SELECT state,COUNT(*) AS count FROM ticket_mail GROUP BY state').all(),
  ]);
  return Response.json({ config, counts, mail, mailReady: registrationMailConfigured(settings()) },
    { headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(req: Request) {
  try {
    authorize(req);
    return await forwardParticipation(req) ?? await report();
  } catch (error) { return responseError(error); }
}

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    authorize(req);
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Проверьте параметры регистрации.');
    const forwarded = await forwardParticipation(req, input);
    if (forwarded) return forwarded;
    const { action, open, groups } = input as { action?: string; open?: boolean; groups?: unknown };
    if (action === 'retryMail') {
      const rows = await db().prepare(`SELECT ticket FROM ticket_mail WHERE state='pending'
        OR (state='sending' AND attempted<?) ORDER BY attempted LIMIT 20`).bind(Date.now() - 120000).all<{ ticket: number }>();
      // Leave slower batches pending instead of starting another 20s transport call near the gateway timeout.
      const deadline = Date.now() + 18000;
      for (let i = 0; i < rows.results.length && Date.now() < deadline; i += 4) {
        await Promise.all(rows.results.slice(i, i + 4).map(row => deliverTicket(row.ticket)));
      }
      return await report();
    }
    if (action !== 'settings' || typeof open !== 'boolean' || typeof groups !== 'number' || !Number.isInteger(groups) || groups < 13 || groups > 99) {
      throw fail('Укажите от 13 до 99 групп.');
    }
    if (open && !registrationMailConfigured(settings())) {
      throw fail('Сначала настройте почтовый сервис, адрес отправителя и секрет для кодов входа.');
    }
    const result = await db().prepare(`INSERT INTO lottery_settings(id,open,groups,updated) VALUES(1,?,?,?)
      ON CONFLICT(id) DO UPDATE SET open=excluded.open,groups=excluded.groups,updated=excluded.updated
      WHERE lottery_settings.groups<=excluded.groups`).bind(open ? 1 : 0, groups, Date.now()).run();
    if (!result.meta.changes) throw fail('Уменьшать ёмкость после настройки нельзя.');
    return await report();
  } catch (error) { return responseError(error); }
}

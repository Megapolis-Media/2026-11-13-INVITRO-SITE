import { readDraw, type DrawQuery, type DrawTicket } from '@/lib/participant/draw';
import { fail, settings } from '@/lib/participant/server';
import { drawnTicketIds } from './drawn-ticket';
import type { EventConfig } from './config';

async function queryTickets(query: DrawQuery): Promise<DrawTicket[]> {
  const { INVITRO_DRAW_URL: address, INVITRO_DRAW_TOKEN: token, INVITRO_PUBLIC_ORIGIN: origin } =
    settings() as ReturnType<typeof settings> & {
      INVITRO_DRAW_URL?: string; INVITRO_DRAW_TOKEN?: string; INVITRO_PUBLIC_ORIGIN?: string;
    };
  if (!address) return readDraw(query);
  const unavailable = () => fail('Проверка билетов временно недоступна. Повторите попытку.', 503);
  if (!token || !origin) throw unavailable();
  const response = await fetch(new URL('/internal/v1/draw', address), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { 'X-Invitro-Service-Token': token, 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(query),
  }).catch(() => { throw unavailable(); });
  if (!response.ok) throw unavailable();
  const rows: unknown = await response.json().catch(() => null);
  if (!Array.isArray(rows)) throw unavailable();
  const seen = new Set<number>();
  return rows.map(row => {
    if (!row || !Number.isSafeInteger(row.id) || row.id < 1 || seen.has(row.id) ||
        ('ids' in query ? !query.ids.includes(row.id) : (row.id - 1) % 10 !== query.digit) ||
        typeof row.name !== 'string' || typeof row.agglomeration !== 'string' || typeof row.kind !== 'string') {
      throw unavailable();
    }
    seen.add(row.id);
    return { id: row.id, kind: row.kind, name: row.name, agglomeration: row.agglomeration };
  });
}

export async function verifiedWinners(config: EventConfig) {
  if (!config.winners.length) return config;
  const ids = config.winners.map(w => w.ticket);
  if (new Set(ids).size !== ids.length) throw fail('Этот билет уже есть в списке победителей.');
  const places = config.winners.map(w => w.place);
  if (new Set(places).size !== places.length) throw fail('Это место уже занято. Проверьте места победителей.');
  const participants = new Map((await queryTickets({ ids })).map(ticket => [ticket.id, ticket]));
  const winners = config.winners.map(({ ticket, place, prize, avatar }) => {
    const participant = participants.get(ticket);
    if (!participant) throw fail('Такого билета нет в базе.', 404);
    return { ticket, place, prize, avatar, name: participant.name, agglomeration: participant.agglomeration };
  });
  return { ...config, winners };
}

export async function lookup(id: number) {
  if (!Number.isSafeInteger(id) || id < 1) throw fail('Проверьте номер билета.');
  const [ticket] = await queryTickets({ ids: [id] });
  if (!ticket) throw fail('Такого билета нет в базе.', 404);
  return ticket;
}

export function matchingTickets(value: string) {
  const ids = drawnTicketIds(value);
  if (!ids.length) throw fail('Введите номер билета, например 1-111 или 11-111.');
  return queryTickets({ ids });
}

export function roundTickets(id: number) {
  return queryTickets({ digit: (id - 1) % 10 });
}

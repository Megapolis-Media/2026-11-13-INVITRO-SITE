import type { prizeMatches } from './drawn-ticket';
import type { TicketRow } from './exports';

type Contact = Pick<TicketRow, 'number' | 'first' | 'last' | 'email' | 'agglomeration'>;

export async function roundWorkbook(round: string, groups: ReturnType<typeof prizeMatches>, rows: Contact[]) {
  const contacts = new Map(rows.map(row => [row.number, row]));
  const prizes = [
    ['Главный приз', groups.main ? [groups.main] : []],
    ['Дополнительный приз', groups.two],
    ['Массовый приз', groups.one],
  ] as const;
  const changed = 'Результаты изменились. Повторите поиск перед выгрузкой.';
  const records = prizes.flatMap(([prize, tickets]) => tickets.map(ticket => {
    const row = contacts.get(ticket.number);
    if (!row || ticket.name !== [row.first, row.last].join(' ') || ticket.agglomeration !== row.agglomeration) {
      throw Error(changed);
    }
    return {
      'Приз': prize, 'Билет': ticket.number, 'Фамилия': row.last, 'Имя': row.first,
      'Агломерация': row.agglomeration, 'Почта': row.email, 'Выпавший номер': round,
    };
  }));
  if (records.length !== rows.length || contacts.size !== rows.length) throw Error(changed);
  if (!records.length) throw Error('Нет билетов для выгрузки.');

  const X = await import('xlsx');
  const book = X.utils.book_new();
  const sheet = X.utils.json_to_sheet(records);
  sheet['!cols'] = [26, 14, 26, 22, 32, 44, 22].map(wch => ({ wch }));
  sheet['!autofilter'] = { ref: sheet['!ref']! };
  X.utils.book_append_sheet(book, sheet, 'Розыгрыш ' + round);
  return new Blob([X.write(book, { type: 'array', bookType: 'xlsx' })], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

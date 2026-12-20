export const sections = {
  greetings: 'Приветы',
  orders: 'Стол заказов',
  postcards: 'Открытки',
  messages: 'Обращения',
  files: 'Файлы',
} as const;
export type Section = keyof typeof sections;
export const filters = {
  greetings: { all: 'Все приветы', text: 'Только текст', media: 'С вложением' },
  orders: { all: 'Все заказы', dedication: 'С посвящением' },
  postcards: { all: 'Все статусы', queued: 'В очереди', sending: 'Отправляются', sent: 'Отправлены', undelivered: 'Не доставлено' },
  messages: { all: 'Все обращения', support: 'Техподдержка', organizers: 'Организаторам' },
  files: { all: 'Все файлы', image: 'Фото', audio: 'Аудио', video: 'Видео' },
} as const;
export const pageSize = 30;
export type InboxRow = {
  id: string;
  created: number;
  sender: string;
  details?: string;
  recipient?: string;
  email?: string;
  body?: string | null;
  track?: string;
  delivery?: 'sent' | 'sending' | 'queued' | 'undelivered';
  media?: string;
  kind?: string;
};
export type InboxPage = {
  counts: Record<Section, number>;
  total: number;
  rows: InboxRow[];
  mailReady: boolean;
};

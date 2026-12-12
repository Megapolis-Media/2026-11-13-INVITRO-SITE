import { db } from '@/lib/participant/server';
import { emptyMetrika, isCounterId, type MetrikaSettings } from './config';

export async function readMetrika(): Promise<MetrikaSettings> {
  const row = await db().prepare('SELECT counter_id, enabled, webvisor FROM metrika_settings WHERE id = 1')
    .first<{ counter_id: string; enabled: number; webvisor: number }>();
  if (!row) return emptyMetrika;
  const counterId = isCounterId(row.counter_id) ? row.counter_id : '';
  return { counterId, enabled: row.enabled === 1 && Boolean(counterId), webvisor: row.webvisor === 1 };
}

export async function saveMetrika(settings: MetrikaSettings) {
  const { counterId, enabled, webvisor } = settings;
  await db().prepare(`INSERT INTO metrika_settings (id, counter_id, enabled, webvisor) VALUES (1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET counter_id = excluded.counter_id,
    enabled = excluded.enabled, webvisor = excluded.webvisor`)
    .bind(counterId, Number(enabled), Number(webvisor)).run();
  return settings;
}
